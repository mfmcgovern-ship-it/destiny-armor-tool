// The v=dev markers are replaced with the build number on publish, so browsers never mix old and new files.
import * as B from "./bungie.js?v=dev";
import { parseProfile, discardPicks, dimSearch, dimLoadoutLink, cosmetics, STATS, GRADES, gradeWeapons, markDuplicates, weaponPicks } from "./analysis.js?v=dev";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (p) => (p ? `<img class="icon" loading="lazy" src="${esc(B.iconUrl(p))}" alt="">` : "");
const status = (msg, cls = "muted") => { $("#status").className = cls; $("#status").textContent = msg; };

const WAUDIT_KEY = "weapon_audit_settings";
const WSKIP_KEY = "weapon_audit_keep"; // ids of weapons unticked in the Weapon audit list
const loadSkip = () => { try { return new Set(JSON.parse(localStorage.getItem(WSKIP_KEY)) || []); } catch { return new Set(); } };
const state = { data: null, picks: [], wpicks: [], wskip: loadSkip(), wlOk: false, cos: [], loadout: {}, sort: {} };

// ---- Generic sortable table ---------------------------------------------------
function table(el, cols, rows, id) {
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
  const body = rows.slice(0, 1500).map((r) => `<tr>${cols.map((c) => `<td class="${c.num ? "num" : ""}">${c.html ? c.html(r) : esc(r[c.key])}</td>`).join("")}</tr>`).join("");
  el.innerHTML = `<p class="muted">${rows.length} item${rows.length === 1 ? "" : "s"}${rows.length > 1500 ? " (first 1500 shown)" : ""}</p><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  el.querySelectorAll("th").forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.k;
    state.sort[id] = { key: k, dir: s.key === k ? -s.dir : (cols.find((c) => c.key === k).num ? -1 : 1) };
    renderAll();
  }));
}

const filters = (name) => Object.fromEntries([...document.querySelectorAll(`.filters[data-for=${name}] [data-f]`)]
  .map((e) => [e.dataset.f, e.type === "checkbox" ? e.checked : e.value.trim().toLowerCase()]));

const statCols = STATS.map(([h, n]) => ({ key: "s" + h, label: n.slice(0, 3), num: true, html: (r) => r.base[h], sort: (r) => r.base[h] }));
const nameCell = (r) => `${icon(r.icon)} <span class="${r.exotic || r.rarity === "Exotic" ? "exotic" : "legendary"}">${esc(r.name)}</span>${r.locked ? ' <span class="locked" title="Locked">🔒</span>' : ""}`;
const gradeBadge = (g) => (g ? `<span class="grade g-${g}">${g}</span>` : `<span class="muted" title="Not in the roll list">–</span>`);
const gradeSort = (w) => (w.grade ? GRADES.indexOf(w.grade) : 9);
const modeText = (label, m) => (m ? `${label} ${m.grade}${m.roll && m.grade !== "F" ? `: ${m.roll.join(" + ")}` : ""}` : "");
const gradeCell = (w) => `${gradeBadge(w.grade)}${w.pve ? `<span class="perks"> ${esc(modeText("PvE", w.pve))}<br>&nbsp; &nbsp; ${esc(modeText("PvP", w.pvp))}</span>` : ""}`;
const addBtn = (kind) => (r) => `<button class="add" data-add="${kind}" data-id="${esc(r.id)}" title="Add to loadout">+</button>`;

// ---- Tabs -----------------------------------------------------------------------
function renderAudit() {
  const unlockedOnly = $("#audit-unlocked").checked;
  const picks = state.picks.filter((p) => !unlockedOnly || !p.item.locked);
  const by = (f) => picks.reduce((m, p) => ((m[f(p)] = (m[f(p)] || 0) + 1), m), {});
  const why = by((p) => p.why.split(" (")[0].split(":")[0]);
  $("#audit-summary").innerHTML = `<div class="summary"><div><b>${picks.length}</b>to discard</div>` +
    Object.entries(why).map(([k, v]) => `<div><b>${v}</b>${esc(k)}</div>`).join("") +
    `<div><b>${picks.filter((p) => p.item.locked).length}</b>locked</div></div>`;
  table($("#audit-table"), [
    { key: "name", label: "Item", html: (p) => nameCell(p.item), sort: (p) => p.item.name },
    { key: "cls", label: "Class", html: (p) => esc(p.item.cls), sort: (p) => p.item.cls },
    { key: "slot", label: "Slot", html: (p) => esc(p.item.slot), sort: (p) => p.item.slot },
    { key: "tier", label: "Tier", num: true, html: (p) => p.item.tier, sort: (p) => p.item.tier },
    { key: "arch", label: "Archetype", html: (p) => esc(p.item.archetype), sort: (p) => p.item.archetype },
    { key: "total", label: "Base total", num: true, html: (p) => p.item.total, sort: (p) => p.item.total },
    { key: "why", label: "Why" },
  ], picks, "audit");
}

function renderWeaponAudit() {
  if (!state.wlOk) {
    $("#waudit-summary").innerHTML = `<p class="error">The roll list didn't load, so weapons can't be graded right now. Try again later.</p>`;
    $("#waudit-table").innerHTML = "";
    return;
  }
  const unlockedOnly = $("#waudit-unlocked").checked;
  const grades = new Set([...document.querySelectorAll("#waudit-grades [data-g]")].filter((e) => e.checked).map((e) => e.dataset.g));
  const dupesOn = $("#waudit-dupes").checked;
  localStorage.setItem(WAUDIT_KEY, JSON.stringify({ grades: [...grades], dupes: dupesOn, unlocked: unlockedOnly }));
  const picks = weaponPicks(state.data.weapons, grades, dupesOn).filter((p) => !unlockedOnly || !p.item.locked);
  state.wpicks = picks;
  renderWeaponSummary();
  table($("#waudit-table"), [
    { key: "sel", label: "Delete", html: (p) => `<input type="checkbox" class="wsel" data-id="${esc(p.item.id)}"${state.wskip.has(p.item.id) ? "" : " checked"} title="Untick to keep this weapon">`,
      sort: (p) => Number(!state.wskip.has(p.item.id)) },
    { key: "name", label: "Weapon", html: (p) => nameCell(p.item), sort: (p) => p.item.name },
    { key: "type", label: "Type", html: (p) => esc(p.item.type), sort: (p) => p.item.type },
    { key: "tier", label: "Tier", num: true, html: (p) => p.item.tier, sort: (p) => p.item.tier },
    { key: "grade", label: "Grade", html: (p) => gradeCell(p.item), sort: (p) => gradeSort(p.item) },
    { key: "why", label: "Why" },
    { key: "where", label: "Where", html: (p) => esc(p.item.where), sort: (p) => p.item.where },
  ], picks, "waudit");
}

// Weapons still ticked in the list: these go into the DIM search.
const selectedWeapons = () => state.wpicks.filter((p) => !state.wskip.has(p.item.id));

function renderWeaponSummary() {
  const picks = state.wpicks, sel = selectedWeapons();
  const dupes = sel.filter((p) => p.why.includes("Duplicate")).length;
  const counts = Object.fromEntries(GRADES.map((g) => [g, state.data.weapons.filter((w) => w.grade === g).length]));
  $("#waudit-summary").innerHTML = `<div class="summary"><div><b>${sel.length}</b>marked for deletion</div>` +
    (picks.length > sel.length ? `<div><b>${picks.length - sel.length}</b>unticked (kept)</div>` : "") +
    ($("#waudit-dupes").checked ? `<div><b>${dupes}</b>duplicates</div>` : "") +
    `<div><b>${sel.filter((p) => p.item.locked).length}</b>locked</div>` +
    `<div><b>${counts.S} · ${counts.A} · ${counts.B} · ${counts.F}</b>you own S · A · B · F</div>` +
    `<div><b>${counts[""]}</b>not graded</div></div>`;
}

const saveSkip = () => localStorage.setItem(WSKIP_KEY, JSON.stringify([...state.wskip]));

function renderArmor() {
  const f = filters("armor");
  const rows = state.data.armor.filter((a) =>
    (!f.q || [a.name, a.set, a.archetype].join(" ").toLowerCase().includes(f.q)) &&
    (!f.cls || a.cls.toLowerCase() === f.cls) && (!f.slot || a.slot.toLowerCase() === f.slot) &&
    (!f.rarity || (f.rarity === "exotic") === a.exotic));
  table($("#armor-table"), [
    { key: "add", label: "", html: addBtn("armor"), sort: () => 0 },
    { key: "name", label: "Item", html: nameCell },
    { key: "cls", label: "Class" }, { key: "slot", label: "Slot" },
    { key: "tier", label: "Tier", num: true }, { key: "archetype", label: "Archetype" },
    { key: "set", label: "Set" }, ...statCols, { key: "total", label: "Total", num: true },
    { key: "where", label: "Where" },
  ], rows, "armor");
}

function renderWeapons() {
  const f = filters("weapons");
  const rows = state.data.weapons.filter((w) =>
    (!f.q || [w.name, w.type, w.frame, ...w.perks, ...w.alt].join(" ").toLowerCase().includes(f.q)) &&
    (!f.slot || w.slot.toLowerCase() === f.slot) && (!f.element || w.element.toLowerCase() === f.element) &&
    (!f.ammo || w.ammo.toLowerCase() === f.ammo) &&
    (!f.grade || (f.grade === "none" ? !w.grade : (w.grade || "").toLowerCase() === f.grade)));
  table($("#weapons-table"), [
    { key: "add", label: "", html: addBtn("weapon"), sort: () => 0 },
    { key: "name", label: "Weapon", html: nameCell },
    { key: "type", label: "Type" }, { key: "slot", label: "Slot" }, { key: "element", label: "Element" },
    { key: "ammo", label: "Ammo" }, { key: "tier", label: "Tier", num: true },
    { key: "grade", label: "Grade", html: (w) => gradeBadge(w.grade), sort: gradeSort },
    { key: "perks", label: "Perks", html: (w) => `<span class="perks">${esc([w.frame, ...w.perks].filter(Boolean).join(" · "))}${w.alt.length ? `<br>also: ${esc(w.alt.join(", "))}` : ""}</span>`, sort: (w) => w.perks.join() },
    { key: "where", label: "Where" },
  ], rows, "weapons");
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
  document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + b.dataset.tab));
  }));
  try { // restore the Weapon audit tick boxes from the last visit
    const saved = JSON.parse(localStorage.getItem(WAUDIT_KEY));
    if (saved) {
      document.querySelectorAll("#waudit-grades [data-g]").forEach((e) => (e.checked = saved.grades.includes(e.dataset.g)));
      $("#waudit-dupes").checked = !!saved.dupes;
      $("#waudit-unlocked").checked = !!saved.unlocked;
    }
  } catch { /* ignore */ }
  document.querySelectorAll(".filters [data-f], #audit-unlocked, #waudit-unlocked, #waudit-grades input, #loadout-subclass, #loadout-name")
    .forEach((e) => e.addEventListener("input", renderAll));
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
      renderLoadout();
    }
    const rm = e.target.closest("[data-remove]");
    if (rm) { delete state.loadout[rm.dataset.remove]; renderLoadout(); }
  });
  $("#copy-search").addEventListener("click", async () => {
    const unlockedOnly = $("#audit-unlocked").checked;
    const ids = state.picks.filter((p) => !unlockedOnly || !p.item.locked).map((p) => p.item.id);
    await navigator.clipboard.writeText(dimSearch(ids));
    $("#copy-msg").textContent = `Copied a search for ${ids.length} items. Paste it into DIM's search bar.`;
  });
  $("#waudit-table").addEventListener("change", (e) => {
    const box = e.target.closest(".wsel");
    if (!box) return;
    if (box.checked) state.wskip.delete(box.dataset.id); else state.wskip.add(box.dataset.id);
    saveSkip();
    renderWeaponSummary();
  });
  const tickAll = (on) => {
    for (const p of state.wpicks) on ? state.wskip.delete(p.item.id) : state.wskip.add(p.item.id);
    saveSkip();
    renderWeaponAudit();
  };
  $("#wsel-all").addEventListener("click", () => tickAll(true));
  $("#wsel-none").addEventListener("click", () => tickAll(false));
  $("#wcopy-search").addEventListener("click", async () => {
    const ids = selectedWeapons().map((p) => p.item.id); // grade boxes and row ticks both applied
    await navigator.clipboard.writeText(dimSearch(ids));
    $("#wcopy-msg").textContent = `Copied a search for ${ids.length} weapons. Paste it into DIM's search bar.`;
  });
  $("#loadout-copy").addEventListener("click", async () => {
    if (!state.loadoutUrl) return;
    await navigator.clipboard.writeText(state.loadoutUrl);
    $("#loadout-msg").textContent = "Link copied.";
  });
  $("#loadout-clear").addEventListener("click", () => { state.loadout = {}; renderLoadout(); });
  $("#loadout-link").addEventListener("click", (e) => { if (!state.loadoutUrl) e.preventDefault(); });
  $("#signin").addEventListener("click", B.signIn);
}

// ---- Start -------------------------------------------------------------------------
async function start() {
  wire();
  const demo = new URLSearchParams(location.search).has("demo");
  try {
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
    const wlP = fetch("data/wishlist.json?v=dev").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    status("Reading your gear from Bungie…");
    const profile = demo ? await fetch("data/demo-profile.json?v=dev").then((r) => r.json()) : await B.loadProfile(token);
    const man = await manP;
    state.data = parseProfile(profile, man);
    state.picks = discardPicks(state.data.armor);
    const wl = await wlP;
    state.wlOk = !!wl;
    if (wl) {
      gradeWeapons(state.data.weapons, wl);
      markDuplicates(state.data.weapons);
    }
    state.cos = cosmetics(profile, man);
    $("#account").innerHTML = `${esc(state.data.displayName)}${demo ? " (demo)" : ""} · <a href="#" id="signout">${demo ? "Leave demo" : "Sign out"}</a>`;
    $("#signout").addEventListener("click", (e) => { e.preventDefault(); B.signOut(); location.href = location.pathname; });
    status(`${state.data.armor.length} armor pieces and ${state.data.weapons.length} weapons loaded.`);
    $("#tabs").hidden = false;
    $("#tab-audit").hidden = false;
    renderAll();
  } catch (err) {
    console.error(err);
    status(err.message, "error");
    if (!demo && !B.savedToken()) $("#welcome").hidden = false;
  }
}

start();
