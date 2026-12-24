import { STATS, dimSearch, rollInfo } from "./analysis.js?v=dev";

// Bungie's May 9, 2024 Spirit columns. Targets are curated PvE suggestions.
const first = ["Inmost Light", "Assassin", "Ophidian"];
const second = ["Star-Eater", "Synthoceps", "Verity"];
export const pools = {
  Warlock: {
    item: "Solipsism",
    rows: [...first, "Stag", "Filaments", "Necrotic", "Osmiomancy", "Apotheosis"],
    cols: [...second, "Vesper", "Harmony", "Starfire", "Swarm", "Claw"],
    targets: {
      "Apotheosis/Star-Eater": "Burst Super damage followed by ability casts.",
      "Apotheosis/Verity": "Build grenade damage before a post-Super ability burst.",
      "Osmiomancy/Verity": "Combine grenade recharge with matching weapon kills."
    }
  },
  Titan: {
    item: "Stoicism",
    rows: [...first, "Severance", "Hoarfrost", "Eternal Warrior", "Abeyant", "Bear"],
    cols: [...second, "Contact", "Scars", "Horn", "Alpha Lupi", "Armamentarium"],
    targets: {
      "Inmost Light/Synthoceps": "Cycle abilities and boost melee damage in groups.",
      "Inmost Light/Contact": "Recharge abilities between jolting melee attacks.",
      "Eternal Warrior/Star-Eater": "Chain Super burst damage into matching weapon damage.",
      "Assassin/Synthoceps": "Pair close-range melee damage with invisibility."
    }
  }
};

const normalize = name => name.replace(/^Spirit of (the )?/i, "").trim().toLowerCase();
export function collection(armor, cls) {
  const pool = pools[cls], unknown = [], seen = new Set();
  const cells = pool.rows.flatMap(row => pool.cols.map(col => ({
    row, col, target: pool.targets[row + "/" + col], copies: []
  })));
  for (const a of armor) {
    if (!a.exotic || a.slot !== "Class Item" || a.cls !== cls || a.name !== pool.item || seen.has(a.id)) continue;
    seen.add(a.id);
    const names = [...new Set((a.spirits || []).map(normalize))];
    const cell = names.length === 2 && cells.find(c =>
      names.includes(normalize(c.row)) && names.includes(normalize(c.col)));
    if (cell) cell.copies.push(a);
    else unknown.push(a);
  }
  for (const c of cells) {
    c.status = c.copies.length > 1 ? "multiple" : c.copies.length ? "owned" : c.target ? "farm" : "missing";
  }
  const owned = cells.filter(c => c.copies.length).length;
  return { ...pool, cells, unknown, owned, total: seen.size, extra: seen.size - unknown.length - owned };
}

export function mountCollection(root, armor, esc, nameCell = a => esc(a.name)) {
  const books = Object.fromEntries(Object.keys(pools).map(cls => [cls, collection(armor, cls)]));
  const count = Object.values(books).reduce((n, b) => n + b.owned, 0);
  root.innerHTML = `
    <h2>Exotic class items · ${count} / 128 pairs</h2>
    <div class="row">${Object.entries(books).map(([cls,b]) =>
      `<button data-book="${cls}">${cls} · ${b.item} · ${b.owned}/64</button>`).join("")}</div>
    <div data-summary class="summary"></div>
    <div data-warning></div>
    <div class="row spirit-key"><b class="owned">✓ Owned</b><b class="multiple">× Copies</b>
      <b class="farm">★ Farm for PvE</b><b class="missing">– Missing</b></div>
    <div class="spirit-scroll"></div>
    <div class="spirit-detail" aria-live="polite"></div>
    <h3>Missing PvE targets</h3><div data-targets class="row"></div>
    <p class="muted">Full inventory, including equipped and locked items. Each pair counts once.
    Multiple copies may have different stats. Class items stay out of automatic dismantle recommendations.</p>`;
  const find = s => root.querySelector(s);
  const detail = find(".spirit-detail");
  const describe = a => {
    const stats = a.statsVerified ? STATS.filter(([h]) => a.base[h]).map(([h,n]) => n+" "+a.base[h]).join(" · ") : "Base stats unverified";
    return `<article>${nameCell(a)}<br><strong>${esc(a.archetype || "Unknown archetype")} · ${a.power} Power</strong>
      <div>${esc(stats)}</div>${a.statsVerified ? esc(rollInfo(a).label) : ""}
      <div>${esc(a.where)} · ${a.locked ? "Locked" : "Unlocked"}</div>
      <code>id:${esc(a.id)}</code></article>`;
  };
  function show(cls) {
    const b = books[cls];
    root.querySelectorAll("[data-book]").forEach(btn => btn.setAttribute("aria-pressed", btn.dataset.book === cls));
    find("[data-summary]").innerHTML = [[b.owned+"/64","Owned pairs"],[64-b.owned,"Missing"],[b.total,"Pieces"],[b.extra,"Extra copies"]]
      .map(([value,label]) => `<div><b>${value}</b>${label}</div>`).join("");
    find("[data-warning]").innerHTML = b.unknown.length ?
      `<details><summary class="error">${b.unknown.length} unresolved items · missing pairs may already be owned</summary>
      ${b.unknown.map(describe).join("")}</details>` : "";
    find(".spirit-scroll").innerHTML = `<table aria-label="${b.item} Spirit combinations">
      <thead><tr><th scope="col">First ↓ / Second →</th>${b.cols.map(col => `<th scope="col">${col}</th>`).join("")}</tr></thead>
      <tbody>${b.rows.map((row,r) => `<tr><th scope="row">${row}</th>${b.cols.map((col,j) => {
        const i = 8*r+j, c = b.cells[i], n = c.copies.length;
        const label = row+" + "+col+" · "+(n ? n+" owned" : c.target ? "Farm for PvE" : "Missing");
        return `<td><button class="${c.status}" data-pair="${i}" title="${label}" aria-label="${label}">${n>1?"×"+n:n?"✓":c.target?"★":"–"}</button></td>`;
      }).join("")}</tr>`).join("")}</tbody></table>`;
    find("[data-targets]").innerHTML = b.cells.map((c,i) => c.status === "farm" ?
      `<button data-pair="${i}">${c.row} + ${c.col}</button>` : "").join("") || "All suggested pairs collected.";
    function select(i) {
      const c = b.cells[i];
      root.querySelectorAll("[data-pair]").forEach(btn => btn.setAttribute("aria-pressed", Number(btn.dataset.pair) === i));
      detail.innerHTML = `<strong>${c.row} + ${c.col}</strong> · ${c.copies.length} found
        ${c.target ? "<div>"+c.target+"</div>" : ""}
        <div class="slotgrid">${c.copies.map(describe).join("")}</div>
        ${c.copies.length ? '<button data-copy>Copy DIM search for this pair</button>' : ""}`;
      if (c.copies.length) find("[data-copy]").onclick = async event => {
        const query = dimSearch(c.copies.map(a => a.id)), btn = event.currentTarget;
        try { await navigator.clipboard.writeText(query); btn.textContent = "Copied"; }
        catch { window.prompt("Copy this DIM search", query); }
      };
    }
    root.querySelectorAll("[data-pair]").forEach(btn => btn.onclick = () => select(Number(btn.dataset.pair)));
    select(Math.max(0, b.cells.findIndex(c => c.copies.length)));
  }
  root.querySelectorAll("[data-book]").forEach(btn => btn.onclick = () => show(btn.dataset.book));
  show("Warlock");
}
