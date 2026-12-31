// One immutable event per change. A removal only affects additions the user saw.
// Offline edits cannot erase another browser's unrelated targets.
const uuid = id => typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const label = s => typeof s === "string" && s.length <= 150 && s.trim() && !/[\x00-\x1f]/.test(s);
export const norm = s => s.trim().replace(/\s+/g, " ").replace(/[’‘]/g, "'").toLowerCase();
export const rollKey = roll => JSON.stringify([norm(roll.name), roll.perks.map(norm).sort()]);

export function farmLog(account, storage) {
  if (!/^(demo|\d{1,20})$/.test(account)) throw Error("Missing Destiny account");
  const prefix = "farm-rolls-v1:" + account + ":";
  function check(e, id) {
    if (!uuid(id) || e?.id !== id || e.account !== account || e.v !== 1 ||
        !Array.isArray(e.remove) || e.remove.length > 512 || !e.remove.every(uuid) ||
        e.remove.includes(id) || (e.add !== null && (!label(e.add?.name) ||
          !Array.isArray(e.add.perks) || e.add.perks.length > 2 || !e.add.perks.every(label)))) {
      throw Error("Invalid weapon change");
    }
    return {v:1, account, id, remove:e.remove, add:e.add && {name:e.add.name, perks:e.add.perks}};
  }
  function events() {
    const all = new Map();
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      all.set(id, check(JSON.parse(storage.getItem(key)), id));
    }
    return all;
  }
  function list() {
    const all = [...events().values()].sort((a,b) => a.id.localeCompare(b.id));
    const removed = new Set(all.flatMap(e => e.remove)), rolls = new Map();
    for (const {id, add} of all) {
      if (!add || removed.has(id)) continue;
      const key = rollKey(add);
      if (!rolls.has(key)) rolls.set(key, {...add, ids:[]});
      rolls.get(key).ids.push(id);
    }
    return [...rolls.values()].sort((a,b) => a.name.localeCompare(b.name));
  }
  function change(add, remove = []) {
    const current = list();
    if (remove.length && !current.some(r => r.ids.join() === remove.join())) throw Error("Target changed. Cancel and try again.");
    if (add && current.some(r => rollKey(r) === rollKey(add))) {
      if (!remove.length) return false;
      throw Error("That roll is already saved.");
    }
    const id = crypto.randomUUID();
    storage.setItem(prefix + id, JSON.stringify(check({v:1, account, id, add, remove}, id)));
    return true;
  }
  async function sync(root) {
    if (account === "demo") throw Error("Demo mode");
    const dir = await root.getDirectoryHandle("destiny-farm-" + account, {create:true});
    const pending = events();
    let errors = 0, changed = false;
    for await (const [name, handle] of dir.entries()) {
      const id = name.slice(0,-5);
      if (!name.endsWith(".json") || !uuid(id) || handle.kind !== "file") continue;
      try {
        const file = await handle.getFile();
        if (file.size > 32768) throw Error("Oversized event");
        if (!file.size && pending.has(id)) continue; // interrupted local write
        const record = JSON.stringify(check(JSON.parse(await file.text()), id));
        if (pending.has(id)) {
          if (JSON.stringify(pending.get(id)) !== record) throw Error("Conflicting event");
        } else {
          storage.setItem(prefix + id, record);
          changed = true;
        }
      } catch { errors++; }
      pending.delete(id);
    }
    for (const [id, event] of pending) {
      const file = await dir.getFileHandle(id + ".json", {create:true});
      const stream = await file.createWritable();
      await stream.write(JSON.stringify(event));
      await stream.close();
    }
    return {changed, errors};
  }
  return {list, change, sync, prefix};
}

// Store only the chosen folder handle in IndexedDB. Never share credentials.
export async function farmFolder(account, value) {
  const db = await new Promise((resolve,reject) => {
    const req = indexedDB.open("destiny-farm-folders", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("folders");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction("folders", value === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("folders");
      const req = value === undefined ? store.get(account) : value ? store.put(value,account) : store.delete(account);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
