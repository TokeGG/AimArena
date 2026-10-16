// Free-for-all spawn rules, shared by the game (round start, respawns) and the map tools (editor, importer, server).
// Nobody may appear on top of somebody else: a spot is out while a living player stands within SPAWN_CLEAR metres of it or another respawn used it a
// few seconds ago; among the rest the best minimum distance wins, and a spot that living enemies can see counts for much less. When every spot is
// bad the least bad one is used and the player gets a longer spawn protection.
export const SPAWN_CLEAR = 10;      // metres around a spot that must be free of living players
export const SPAWN_HOLD = 4;        // seconds a spot stays reserved after a respawn used it
export const SPAWN_MIN_GAP = 12;    // map data: two spawn points closer than this are spread apart
export const SPAWN_PER_PLAYER = 2;  // a map needs at least this many spawn points per player slot
export const SPAWN_SEEN_PENALTY = 0.35;

/**
 * Choose among `spots` ({x,z}) for a player. `others`: positions of everybody else who is (or is about to be) in the arena;
 * `held`: [{x,z,t}] recent respawns; `now`: seconds; `sees(spot, other)`: line of sight (optional); `rng()`: 0..1.
 * Returns { spot, index, fallback }.
 */
export function pickFfaSpawn(spots, others, held, now, sees, rng = Math.random) {
  const ranked = [];
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    let nearest = Infinity, seen = false;
    for (const o of others) {
      const d = Math.hypot(o.x - s.x, o.z - s.z);
      if (d < nearest) nearest = d;
      if (!seen && sees && d < 70 && sees(s, o)) seen = true;
    }
    let heldD = Infinity;
    for (const h of held) if (now - h.t < SPAWN_HOLD) heldD = Math.min(heldD, Math.hypot(h.x - s.x, h.z - s.z));
    const near = Math.min(nearest, heldD * 2); // a spot someone just used counts as if an enemy stood twice as close
    const free = nearest >= SPAWN_CLEAR && heldD >= SPAWN_CLEAR;
    ranked.push({ spot: s, index: i, free, nearest: Math.min(nearest, 90), score: Math.min(near, 90) * (seen ? SPAWN_SEEN_PENALTY + 0.0 : 1) });
  }
  const good = ranked.filter((r) => r.free).sort((a, b) => b.score - a.score);
  if (good.length) {
    // pick among the best few (not always the single best, or every respawn would be predictable)
    const top = good.filter((r, i) => i < 3 && r.score >= good[0].score * 0.7);
    const c = top[Math.floor(rng() * top.length)];
    return { spot: c.spot, index: c.index, fallback: false };
  }
  ranked.sort((a, b) => b.score - a.score || b.nearest - a.nearest);
  const c = ranked[0] || { spot: { x: 0, z: 0 }, index: 0 };
  return { spot: c.spot, index: c.index, fallback: true };
}

/** Pairs of spawn points closer than `min` metres: [[i, j, distance]]. */
export function closeSpawns(list, min = SPAWN_MIN_GAP) {
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const d = Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z);
    if (d < min) out.push([i, j, d]);
  }
  return out;
}

/** Drop every spawn that sits within `min` metres of an earlier one (the first stays). Never returns an empty list. */
export function spreadSpawns(list, min = SPAWN_MIN_GAP) {
  const out = [];
  for (const s of list) if (out.every((o) => Math.hypot(o.x - s.x, o.z - s.z) >= min)) out.push(s);
  return out.length ? out : list.slice(0, 1);
}

/** Problems with a free-for-all map's spawn list (text for the editor / importer), empty when it is fine. */
export function spawnWarnings(list, players = 8) {
  const w = [];
  const close = closeSpawns(list);
  if (close.length) w.push(`${close.length} spawn pair${close.length > 1 ? 's are' : ' is'} closer than ${SPAWN_MIN_GAP} m (spawn ${close[0][0] + 1} and ${close[0][1] + 1}: ${close[0][2].toFixed(1)} m). Spread them out.`);
  const need = players * SPAWN_PER_PLAYER;
  if (list.length < need) w.push(`Only ${list.length} spawn points; ${need} or more keep players apart.`);
  return w;
}
