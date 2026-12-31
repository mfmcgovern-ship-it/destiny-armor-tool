import { missingTraits } from "./analysis.js?v=dev";
import { farmLog, farmFolder, norm } from "./farm-sync.js?v=dev";

export function catalog(man) {
  const names = new Map(), traits = new Map(), sources = new Map();
  for (const d of Object.values(man.items)) {
    if (d.t !== 3 || !d.n || ![5,6].includes(d.r)) continue;
    names.set(norm(d.n), d.n);
    if (d.src && !sources.has(norm(d.n))) sources.set(norm(d.n), d.src);
  }
  for (const p of Object.values(man.plugs)) {
    if (p.c === "frames" && p.n) traits.set(norm(p.n), p.n);
  }
  return {names, traits, sources};
}

export function resolveRoll(index, weapon, perks) {
  const name = index.names.get(norm(weapon));
  if (!name) throw Error("Choose a legendary or exotic weapon from the suggestions.");
  const wanted = perks.filter(p => p.trim()).map(p => index.traits.get(norm(p)));
  if (wanted.includes(undefined)) throw Error("Choose each perk from the trait suggestions.");
  if (new Set(wanted).size !== wanted.length) throw Error("Choose two different perks.");
  return {name, perks:wanted};
}

export function statusFor(roll, weapons) {
  const copies = weapons.filter(w => norm(w.name) === norm(roll.name));
  const match = copies.find(w => !missingTraits(w, roll.perks).length);
  return match ? "Found · " + match.where : copies.length ? "Missing perks" : "Missing weapon";
}

function node(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function button(label, action) {
  const el = node("button", label);
  el.onclick = action;
  return el;
}

function connectFolder(log, account, refresh) {
  const connect = document.querySelector("#roll-connect"), stop = document.querySelector("#roll-stop");
  const sync = document.querySelector("#roll-sync"), status = document.querySelector("#roll-status");
  const say = text => { status.textContent = text; };
  if (!window.showDirectoryPicker || account === "demo") {
    connect.hidden = true;
    say(account === "demo" ? "Demo list only." : "Local only. Use desktop Chrome or Edge for folder sync.");
    return () => {};
  }
  let folder, busy = false, queued = false;
  async function run() {
    if (!folder) return;
    if (busy) { queued = true; return; }
    busy = stop.disabled = sync.disabled = true;
    try {
      if (await folder.queryPermission({mode:"readwrite"}) !== "granted") {
        say("Local only. Reconnect to allow folder access.");
        connect.hidden = false;
        return;
      }
      connect.hidden = true;
      const {changed, errors} = await log.sync(folder);
      if (changed) refresh();
      say(errors ? "Some changes could not be synced. Check your folder and retry." :
        "Folder checked · " + folder.name + " · " + new Date().toLocaleTimeString());
    } catch {
      say("Sync interrupted. Local changes retained. Retry or reconnect.");
      connect.hidden = false;
    } finally {
      busy = stop.disabled = sync.disabled = false;
      if (queued) { queued = false; run(); }
    }
  }
  function attach(handle) {
    folder = handle;
    sync.hidden = stop.hidden = !folder;
    connect.hidden = !!folder;
    if (folder) run();
    else say("Saved in this browser only.");
  }
  connect.disabled = true;
  farmFolder(account).then(attach).catch(() => say("Local only. Could not restore folder access."))
    .finally(() => { connect.disabled = false; });
  connect.onclick = async () => {
    connect.disabled = true;
    try {
      const chosen = await window.showDirectoryPicker({mode:"readwrite"});
      await farmFolder(account, chosen);
      attach(chosen);
    } catch (e) {
      if (e.name !== "AbortError") say("Could not connect. Check your browser’s folder permissions.");
    } finally { connect.disabled = false; }
  };
  stop.onclick = async () => {
    try { await farmFolder(account, null); attach(null); }
    catch { say("Could not disconnect. Try again."); }
  };
  sync.onclick = run;
  setInterval(() => { if (!document.hidden) run(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) run(); });
  return run;
}

export function mountWeapons(account, man, refresh, release) {
  const log = farmLog(account, localStorage), index = catalog(man);
  const $ = selector => document.querySelector(selector);
  const form = $("#roll-form"), [weapon, first, second] = form.querySelectorAll("input");
  const submit = form.querySelector("button"), cancel = $("#roll-cancel");
  const message = text => { $("#roll-message").textContent = text; };
  const sync = connectFolder(log, account, refresh);
  window.addEventListener("storage", e => { if (!e.key || e.key.startsWith(log.prefix)) refresh(); });
  for (const [selector, map] of [["#roll-names",index.names],["#roll-perks",index.traits]]) {
    $(selector).replaceChildren(...[...map.values()].sort().map(name => new Option(name,name)));
  }
  let editing = [];
  function reset() {
    editing = [];
    form.reset();
    submit.textContent = "Add weapon";
    cancel.hidden = true;
  }
  cancel.onclick = () => { reset(); message(""); };
  function save(roll, remove = [], wish) {
    try {
      const changed = log.change(roll, remove);
      if (!wish) reset();
      message(!roll ? "Target removed." : changed ? roll.name + " saved." : "Already tracking this roll.");
      if (wish && !release(wish)) message("Weapon saved. Could not release the build. Reload and check your wishlist.");
      refresh();
      sync();
    } catch (e) { message("Check your list. " + e.message); }
  }
  form.onsubmit = event => {
    event.preventDefault();
    try { save(resolveRoll(index, weapon.value, [first.value, second.value]), editing); }
    catch (e) { message(e.message); }
  };
  return (weapons, wishes) => {
    const list = $("#roll-list"), convert = $("#roll-convert");
    list.replaceChildren();
    convert.replaceChildren();

    for (const roll of log.list()) {
      const status = statusFor(roll, weapons), place = index.sources.get(norm(roll.name)) || "Source unknown";
      const card = document.createElement("article"), badge = node("span", status);
      badge.className = "tag";
      card.append(node("b", roll.name), " ", badge, node("p", roll.perks.join(" + ") || "Any roll"), node("p", place),
        button("Edit", () => {
          editing = roll.ids;
          weapon.value = roll.name;
          first.value = roll.perks[0] || "";
          second.value = roll.perks[1] || "";
          submit.textContent = "Save changes";
          cancel.hidden = false;
          message("");
          weapon.focus();
        }), " ", button("Remove", () => {
          if (confirm("Remove " + roll.name + " from your weapon targets on all connected devices?")) save(null, roll.ids);
        }));
      list.append(card);

    }
    const eligible = wishes.filter(w => w.weapons?.length === 1 && w.weapons[0].perks?.length <= 2);
    if (eligible.length) {
      const details = document.createElement("details");
      details.append(node("summary", "Convert a single-weapon wishlist build"));
      for (const wish of eligible) {
        const {name, perks} = wish.weapons[0];
        const row = node("p", wish.name + " · " + [name,...perks].join(" + ") + " ");
        row.append(button("Move to weapon targets", () => {
          if (confirm("Save " + name + " and remove the entire build “" + wish.name +
              "” from this browser’s wishlist? This releases its armor protections and removes its other build goals.")) {
            save({name, perks}, [], wish);
          }
        }));
        details.append(row);
      }
      convert.append(details);
    }

  };
}
