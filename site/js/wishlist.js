import { planBuild } from "./planner.js?v=dev";

// Replan on inventory refresh. Keep the saved copies as well until the player
// explicitly updates the build, so a new drop cannot silently release an old roll.
export function wishlist(builds, data, man) {
  const byId = new Map(data.armor.map(a => [a.id, a]));
  const uses = new Map();
  const entries = builds.map(build => {
    const plan = planBuild({ exotics: build.exotics, sets: build.sets, weapons: [], abilities: [] },
      data, man, { ...build.options, subclass: null });
    const current = plan.rows.filter(r => r.use);
    const ids = new Set([...build.saved, ...current.map(r => r.use.id)]);
    const pieces = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (!item) continue;
      const row = current.find(r => r.use.id === id);
      pieces.push({ item, reason: row ? row.note || row.want : "Saved copy" });
      if (!uses.has(id)) uses.set(id, []);
      uses.get(id).push(build.name);
    }
    return { build, pieces, plan };
  });
  return { uses, entries };
}

export function unprotected(picks, uses) {
  return picks.filter(p => !uses.has(p.item.id));
}
