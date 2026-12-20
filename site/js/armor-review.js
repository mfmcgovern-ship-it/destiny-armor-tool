import { reviewArmor } from "./analysis.js?v=dev";

// Decide what to retain once, before splitting into steps or narrowing the view.
export function armorQueues(armor, protection, focus, visible, inScope, newKeeper) {
  const queues = { dupe: [], lower: [], misfit: [], protected: [] };
  const picks = reviewArmor(armor, undefined, focus, protection);
  const pending = new Set(picks.map(p => p.item.id));
  const retained = armor.filter(a => a.statsVerified && !pending.has(a.id))
    .sort((a,b) => b.tier - a.tier || b.total - a.total);
  for (const p of picks) {
    const a = p.item;
    if (!visible(a) || protection.has(a.id)) continue;
    if (p.kind === "oldexotic") {
      p.keep = retained.find(b => b.exotic && b.name === a.name && b.cls === a.cls &&
        b.slot === a.slot && b.tier >= 4);
    }
    if (!inScope(a) && !(p.keep && newKeeper(p.keep))) continue;
    queues[["lowtier","oldexotic"].includes(p.kind) ? "lower" : p.kind].push(p);
  }
  for (const item of armor) {
    if (!visible(item) || !inScope(item)) continue;
    const why = [item.locked && "Locked", item.equipped && "Equipped",
      ...(protection.get(item.id) || [])].filter(Boolean).join(" · ");
    if (why) queues.protected.push({item, confidence:"protected", why});
  }
  return queues;
}
