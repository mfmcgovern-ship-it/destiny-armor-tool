// Community rotation observations, not a live API. Recheck these anchors if
// Bungie changes the cadence. https://d2communityhub.com/tools/rotations
// Dungeon pairs: https://www.dexerto.com/destiny/destiny-2-dungeon-and-raid-rotation-weekly-schedule-2413002/
const HOUR = 3600000;
const WEEK = HOUR * 168;
const reset = Date.UTC(2026, 11, 15, 17);
const europa = Date.UTC(2026, 11, 20, 13);
const zones = ["Europa", "Nessus", "Cosmodrome", "EDZ", "Dreaming City", "Throne World", "Moon"];
const pairs = [
  ["Warlord’s Ruin", "Pit of Heresy"], ["Prophecy", "Vesper’s Host"],
  ["Grasp of Avarice", "Sundered Doctrine"], ["Duality", "Shattered Throne"],
  ["Pit of Heresy", "Spire of the Watcher"], ["Prophecy", "Ghosts of the Deep"],
  ["Grasp of Avarice", "Warlord’s Ruin"], ["Duality", "Vesper’s Host"],
  ["Spire of the Watcher", "Sundered Doctrine"], ["Ghosts of the Deep", "Shattered Throne"]
];
const cycle = (i, n) => ((i % n) + n) % n;

export function farmWeek(targets, now = Date.now()) {
  const week = Math.floor((now - reset) / WEEK);
  const nextReset = reset + (week + 1) * WEEK;
  const hour = Math.floor(now / HOUR) * HOUR;
  const zone = cycle((hour - europa) / HOUR, zones.length);
  const featured = pairs[cycle(week, pairs.length)];
  const upcoming = pairs[cycle(week + 1, pairs.length)];
  const matches = new Map();
  for (const target of targets) {
    if (target.cls === "Weapon") continue;
    const place = target.place;
    const index = zones.indexOf(place);
    const dungeon = place.endsWith(" · Dungeon") ? place.split(" · ")[0] : "";
    if (index < 0 && !dungeon) continue;
    if (!matches.has(place)) {
      let start;
      if (index >= 0) {
        start = hour + cycle(index - zone, zones.length) * HOUR;
      } else {
        let offset = 0;
        while (offset < pairs.length && dungeon !== "Equilibrium" &&
          !pairs[cycle(week + offset, pairs.length)].includes(dungeon)) offset++;
        if (offset === pairs.length) continue;
        start = reset + (week + offset) * WEEK;
      }
      matches.set(place, { place, start, hourly: index >= 0, targets: [] });
    }
    matches.get(place).targets.push(target);
  }
  return { nextReset, featured, upcoming, zone: zones[zone], hourEnd: hour + HOUR,
    matches: [...matches.values()].sort((a,b) => a.start - b.start) };
}
