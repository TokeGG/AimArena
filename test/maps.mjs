// Map checks for every entry in maps.js (own ray/BFS helpers; reads map data directly, no sim.js).
import assert from 'node:assert/strict';
import { cleanCustomMap } from '../devdata.js';
import { MAPS, MAP_IDS, DEFAULT_MAP, TEAM_MAP_IDS, FFA_MAP_IDS, registerCustomMap, hideCustomMap, cleanLook, CUSTOM_STYLES, MAX_PIECES, LEGACY_MAPS, mapIdOf, packWalls, unpackWalls } from '../maps.js';
import { useMap, wallTop, spawnHeight, floorAt, PLAYER_R, PLAYER_H, STEP_UP } from '../sim.js';
import { useNav, navFieldFrom, navNodeAt, G } from '../nav.js';

const EYE = 1.6, GAP_MIN = 2.2, CLEAR = 0.6, EPS = 1e-6;
const KINDS = ['temple', 'shield', 'cover', 'low', 'ramp', 'walkway', 'gate'];
const HAND_BUILT = (map) => !map.ffa || map.range; // the team maps and the practice yard are drawn by hand (point-symmetric); Dust 2 is derived from a model
const THEME_KEYS = ['haze', 'sky', 'stars', 'marble', 'marbleDark', 'sand', 'sandDark', 'gold', 'floor', 'floorTint',
  'floorLine', 'hemi', 'moon', 'moonDisc', 'moonHalo', 'torch', 'ground', 'mountain', 'cloud', 'accent', 'fog', 'sunDir'];
const near = (a, b) => Math.abs(a - b) < EPS;

// Distance along a ray to the first wall taller than height y (2D slab test), or Infinity.
function rayHit(walls, ox, oz, dx, dz, y, maxT = Infinity) {
  let best = Infinity;
  for (const w of walls) {
    if (w.h <= y || (w.y0 && !w.ramp && y < w.y0)) continue; // walkways: the ray passes underneath
    let t0 = 0, t1 = maxT, ok = true;
    for (const [o, d, lo, hi] of [[ox, dx, w.minX, w.maxX], [oz, dz, w.minZ, w.maxZ]]) {
      if (Math.abs(d) < 1e-12) { if (o < lo || o > hi) { ok = false; break; } continue; }
      let a = (lo - o) / d, b = (hi - o) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) { ok = false; break; }
    }
    if (ok && t0 < best) best = t0;
  }
  return best;
}

// Start points used for flood fill: team spawns (team 1 = -x,-z) or the FFA spawns.
const startPoints = (map) => (map.ffa ? map.ffaSpawns : map.spawns.flatMap((s) => [{ x: s.x, z: s.z }, { x: -s.x, z: -s.z }]));

function reachability(map) {
  useMap(map.id); useNav(map.id, true); // (gates open: the spawns must connect once they are)
  const nodeOf = (p) => { const y = spawnHeight(p.x, p.z); return navNodeAt(p.x, y, p.z); };
  const pts = startPoints(map);
  const f = navFieldFrom(nodeOf(pts[0]));
  for (const p of pts) assert.ok(f[nodeOf(p)] >= 0, `${map.id}: spawn ${p.x},${p.z} cannot walk to spawn ${pts[0].x},${pts[0].z}`);
  // every place a player can stand: free ground cells (not the hollow under a raised floor that is sealed off) and the tops of ramps and decks
  let free = 0, reached = 0;
  for (let c = 0; c < G.NN; c++) {
    if (!G.blocked[c] && !G.up[c]) { free++; if (f[c] >= 0) reached++; }
    if (G.up[c]) { free++; if (f[G.NN + c] >= 0) reached++; }
  }
  return { pct: 100 * reached / free, free, reached };
}

// Longest unobstructed eye-height line anywhere in the arena (origins on a 1 m grid, every 3 degrees).
function longestLine(map) {
  const A = map.size, walls = map.walls;
  let best = 0;
  for (let ox = -A + 0.5; ox <= A - 0.5; ox += 1) for (let oz = -A + 0.5; oz <= A - 0.5; oz += 1) {
    if (walls.some((w) => ox > w.minX && ox < w.maxX && oz > w.minZ && oz < w.maxZ && w.h > EYE)) continue;
    for (let a = 0; a < 360; a += 3) {
      const dx = Math.cos(a * Math.PI / 180), dz = Math.sin(a * Math.PI / 180);
      let tEnd = Infinity;
      if (dx > 1e-9) tEnd = Math.min(tEnd, (A - ox) / dx); else if (dx < -1e-9) tEnd = Math.min(tEnd, (-A - ox) / dx);
      if (dz > 1e-9) tEnd = Math.min(tEnd, (A - oz) / dz); else if (dz < -1e-9) tEnd = Math.min(tEnd, (-A - oz) / dz);
      const L = Math.min(tEnd, rayHit(walls, ox, oz, dx, dz, EYE));
      if (L > best) { best = L; longestLine.at = [ox, oz, a]; }
    }
  }
  return best;
}

assert.deepEqual(MAP_IDS, ['colosseum', 'colosseumffa', 'hubplaza', 'cellblock', 'highline', 'forum', 'skybridge', 'frostfield', 'smelter', 'thegate', 'dust2', 'frozenlake', 'overgrown', 'bazaar', 'cobblerow', 'harbor', 'range']);
assert.equal(DEFAULT_MAP, 'colosseum');
// Fleche offers its own arenas only; the older ones stay known (custom maps and replays made on them), but on no list
const OLD_TEAM = ['hubplaza', 'cellblock', 'highline', 'forum', 'skybridge', 'frostfield', 'smelter', 'thegate'];
assert.deepEqual(TEAM_MAP_IDS, ['colosseum']); assert.ok(TEAM_MAP_IDS.every((id) => MAPS[id].visual.pbr));
assert.deepEqual(FFA_MAP_IDS, ['colosseumffa']);
// the three team maps are three sizes (small, medium, large) and three looks
assert.deepEqual(OLD_TEAM.map((id) => MAPS[id].size).sort((a, b) => a - b), [22, 30, 32, 34, 36, 36, 38, 42]);
assert.equal(new Set(OLD_TEAM.map((id) => MAPS[id].style)).size, OLD_TEAM.length, 'each team map has its own texture style');
// every map the game used to have is mapped to a new one
for (const [old, now] of Object.entries(LEGACY_MAPS)) { assert.ok(!MAPS[old] && MAPS[now], `${old} -> ${now}`); assert.equal(mapIdOf(old), now); }
assert.equal(mapIdOf('nonsense'), DEFAULT_MAP); assert.equal(mapIdOf('dust2'), 'dust2');

for (const id of MAP_IDS) {
  const map = MAPS[id];
  const ARENA = map.size;
  useMap(id);
  assert.ok(Number.isFinite(ARENA) && ARENA >= 15 && ARENA <= 80, `${id} size`);
  assert.equal(typeof map.ffa, 'boolean', `${id} ffa`);
  assert.ok(map.walls.length <= (HAND_BUILT(map) ? 130 : MAX_PIECES), `${id} too many walls (${map.walls.length})`);
  if (map.style) assert.ok(CUSTOM_STYLES.includes(map.style), `${id} style`);
  // keys / types
  assert.equal(map.id, id);
  assert.ok(typeof map.name === 'string' && map.name.length > 0, `${id} name`);
  assert.ok(typeof map.tagline === 'string' && map.tagline.length > 0 && map.tagline.length <= 60, `${id} tagline`);
  assert.ok(Array.isArray(map.walls) && Array.isArray(map.hazards), `${id} walls/hazards`);
  for (const w of map.walls) {
    for (const k of ['minX', 'maxX', 'minZ', 'maxZ', 'h']) assert.ok(Number.isFinite(w[k]), `${id} wall ${k}`);
    assert.ok(w.minX < w.maxX && w.minZ < w.maxZ, `${id} degenerate wall`);
    assert.ok(KINDS.includes(w.kind), `${id} bad kind ${w.kind}`);
    if (map.visual?.pbr) { // fully modelled arenas: the model has its own heights, but low cover must be jumpable and tall cover must hide a standing player
      assert.ok(w.kind === 'low' ? w.h >= 0.9 && w.h <= 1.15 : w.h >= 2.2 && w.h <= 9, `${id} bad height ${w.kind} ${w.h}`);
    } else if (HAND_BUILT(map)) {
      assert.ok(w.h === 3 || w.h === 1 || w.kind === 'temple' || w.kind === 'shield' || w.kind === 'ramp' || w.kind === 'walkway' || w.kind === 'gate', `${id} bad height ${w.h}`);
      if (w.kind === 'low') assert.equal(w.h, 1);
      if (w.kind === 'cover') assert.equal(w.h, 3);
    } else assert.ok(w.h >= 0.3 && w.h <= 20, `${id} height ${w.h}`);
    if (w.kind === 'ramp') { assert.ok(['px', 'nx', 'pz', 'nz'].includes(w.ramp) && w.y0 >= 0 && w.h - w.y0 >= -EPS, `${id} ramp ${JSON.stringify(w)}`); const run = w.ramp[1] === 'x' ? w.maxX - w.minX : w.maxZ - w.minZ; assert.ok((w.h - w.y0) / run <= 1 + EPS, `${id}: a ramp is steeper than 1:1`); }
    if (w.kind === 'walkway') assert.ok(w.y0 >= 2.2 - EPS && w.h - w.y0 >= 0.2 - EPS, `${id} walkway ${JSON.stringify(w)}`);
    // bounds
    assert.ok(w.minX >= -ARENA - EPS && w.maxX <= ARENA + EPS && w.minZ >= -ARENA - EPS && w.maxZ <= ARENA + EPS, `${id} wall outside arena`);
  }
  // point symmetry (walls and hazards)
  if (HAND_BUILT(map)) for (const w of map.walls) {
    assert.ok(map.walls.some((o) => near(o.minX, -w.maxX) && near(o.maxX, -w.minX) && near(o.minZ, -w.maxZ) && near(o.maxZ, -w.minZ) && near(o.h, w.h) && o.kind === w.kind && near(o.y0 || 0, w.y0 || 0)),
      `${id}: wall at ${w.minX},${w.minZ} has no mirror`);
  }
  for (const h of map.hazards) {
    assert.ok(map.hazards.some((o) => near(o.x, -h.x) && near(o.z, -h.z) && near(o.r, h.r)), `${id}: hazard at ${h.x},${h.z} has no mirror`);
    assert.ok(Math.abs(h.x) + h.r <= ARENA && Math.abs(h.z) + h.r <= ARENA, `${id} hazard outside arena`);
    for (const w of map.walls) {
      if (w.kind === 'low' || w.kind === 'walkway') continue; // stepping stones and bridges may sit in lava
      const cx = Math.min(Math.max(h.x, w.minX), w.maxX), cz = Math.min(Math.max(h.z, w.minZ), w.maxZ);
      assert.ok(Math.hypot(h.x - cx, h.z - cz) > h.r + 0.3, `${id} hazard touches a wall`);
    }
  }
  // spawns
  if (map.ffa) {
    assert.ok(Array.isArray(map.ffaSpawns) && map.ffaSpawns.length >= (map.range ? 6 : 16), `${id} needs enough ffaSpawns`);
    assert.ok(!map.spawns, `${id} ffa map must not define team spawns`);
    for (const s of map.ffaSpawns) assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z), `${id} ffa spawn`);
    for (let i = 0; i < map.ffaSpawns.length; i++) for (let j = i + 1; j < map.ffaSpawns.length; j++) {
      const a = map.ffaSpawns[i], b = map.ffaSpawns[j];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= (map.range ? 6 : 12), `${id} ffa spawns ${i},${j} too close`);
    }
  } else {
    assert.equal(map.spawns.length, 3, `${id} needs 3 spawns`);
    assert.ok(!map.ffaSpawns, `${id} team map must not define ffaSpawns`);
    for (const s of map.spawns) for (const k of ['x', 'z', 'yaw']) assert.ok(Number.isFinite(s[k]), `${id} spawn ${k}`);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      assert.ok(Math.hypot(map.spawns[i].x - map.spawns[j].x, map.spawns[i].z - map.spawns[j].z) >= 2.5, `${id} spawn slots ${i},${j} too close`);
    }
  }
  const pts = startPoints(map);
  for (const s of pts) {
    assert.ok(Math.abs(s.x) < ARENA - 0.5 && Math.abs(s.z) < ARENA - 0.5, `${id} spawn outside arena`);
    // no solid at the spawn: not inside or within a body's width of any piece the spawn is not standing on
    const sy = spawnHeight(s.x, s.z);
    for (const w of map.walls) {
      const standsOn = (w.ramp || w.y0) && s.x >= w.minX && s.x <= w.maxX && s.z >= w.minZ && s.z <= w.maxZ;
      if (standsOn) continue;
      if (w.y0 && !w.ramp && sy + PLAYER_H <= w.y0 + 0.05) continue; // under a deck
      const top = w.ramp ? wallTop(w, Math.min(Math.max(s.x, w.minX), w.maxX), Math.min(Math.max(s.z, w.minZ), w.maxZ)) : w.h;
      if (sy >= top - (w.ramp ? STEP_UP : 0.05)) continue;
      assert.ok(!(s.x > w.minX - 0.5 && s.x < w.maxX + 0.5 && s.z > w.minZ - 0.5 && s.z < w.maxZ + 0.5), `${id} spawn ${s.x},${s.z} inside a wall`);
    }
    if (map.ffa && !map.range) assert.ok(!(map.walls.some((w) => w.y0 && !w.ramp && s.x > w.minX && s.x < w.maxX && s.z > w.minZ && s.z < w.maxZ) && sy < 2.2), `${id} spawn ${s.x},${s.z} is under a deck`);
    for (const h of map.hazards) assert.ok(Math.hypot(s.x - h.x, s.z - h.z) > h.r + 0.5, `${id} spawn in hazard`);
  }
  if (!map.ffa) {
    // team 0 must not see team 1 at round start (low, eye and head height)
    for (const s of map.spawns) for (const o of map.spawns) {
      const a = s, b = { x: -o.x, z: -o.z };
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      for (const y of [0.3, EYE, 1.9]) {
        const t = rayHit(map.walls, a.x, a.z, dx / d, dz / d, y, d);
        assert.ok(t < d - 0.1, `${id}: spawn (${a.x},${a.z}) sees (${b.x},${b.z}) at height ${y}`);
      }
    }
    // team spawns face roughly towards the centre of the map
    for (const s of map.spawns) {
      const lx = -Math.sin(s.yaw), lz = -Math.cos(s.yaw), len = Math.hypot(s.x, s.z) || 1;
      assert.ok(lx * (-s.x / len) + lz * (-s.z / len) > 0.5, `${id} spawn (${s.x},${s.z}) yaw does not face the centre`);
    }
  }
  // Minimum gap: for two walls whose extents overlap along one axis, the free gap between them along
  // the other axis must be 0 (touching) or >= 2.2 m, so a player (and a 0.6 m-clearance bot) can pass.
  // If a third wall fills the gap rectangle, there is no free gap to measure and the pair is skipped.
  const gapCheck = HAND_BUILT(map);
  const filled = (x0, x1, z0, z1) => map.walls.some((w) => w.minX < x1 - 0.01 && w.maxX > x0 + 0.01 && w.minZ < z1 - 0.01 && w.maxZ > z0 + 0.01);
  if (gapCheck) for (let i = 0; i < map.walls.length; i++) for (let j = i + 1; j < map.walls.length; j++) {
    const a = map.walls[i], b = map.walls[j];
    const z0 = Math.max(a.minZ, b.minZ), z1 = Math.min(a.maxZ, b.maxZ), x0 = Math.max(a.minX, b.minX), x1 = Math.min(a.maxX, b.maxX);
    const ctx = `(${a.minX},${a.minZ}) (${b.minX},${b.minZ})`;
    if (z1 - z0 > 0.01) {
      const g = x0 - x1; // negative when overlapping
      if (g > 0.01 && g < GAP_MIN - EPS && !filled(x1, x0, z0, z1)) assert.fail(`${id}: x-gap ${g.toFixed(2)} between walls ${i} and ${j} ${ctx}`);
    }
    if (x1 - x0 > 0.01) {
      const g = z0 - z1;
      if (g > 0.01 && g < GAP_MIN - EPS && !filled(x0, x1, z1, z0)) assert.fail(`${id}: z-gap ${g.toFixed(2)} between walls ${i} and ${j} ${ctx}`);
    }
  }
  // theme
  assert.deepEqual(Object.keys(map.theme).filter((k) => k !== 'fire' && k !== 'fireI').sort(), [...THEME_KEYS].sort(), `${id} theme keys`);
  assert.ok(map.theme.sky.length >= 4 && map.theme.sky.every(([p, c]) => p >= 0 && p <= 1 && /^#/.test(c)), `${id} sky`);
  assert.equal(map.theme.hemi.length, 3); assert.equal(map.theme.moon.length, 2);

  // reachability
  const r = reachability(map);
  assert.ok(r.pct >= 95, `${id}: only ${r.pct.toFixed(1)}% of free cells reachable`);
  let extra = '';
  if (map.walls.length < 200) extra = ` longest line ${longestLine(map).toFixed(1)}m`;
  console.log(`${id}: size ${ARENA}, ${map.ffa ? 'ffa' : 'team'}, ${map.walls.length} walls, ${map.hazards.length} hazards, ${r.pct.toFixed(1)}% reachable${extra}`);
}

// custom map looks: an optional style, a few free colours and a draft flag; old maps without them keep the base look
{
  assert.deepEqual(cleanLook({ style: 'nope', colors: { gold: 'red', accent: '#AABBCC', bogus: '#000000' }, hidden: 'yes' }), { colors: { accent: '#aabbcc' } });
  assert.ok(CUSTOM_STYLES.includes('sandstone'));
  const w = [{ minX: -2, maxX: 2, minZ: -1, maxZ: 1, h: 3, kind: 'cover' }];
  assert.ok(registerCustomMap({ id: 'c_look01', name: 'Old', from: 'hubplaza', walls: w }));
  assert.equal(MAPS.c_look01.style, MAPS.hubplaza.style); assert.equal(MAPS.c_look01.theme.gold, MAPS.hubplaza.theme.gold); assert.ok(TEAM_MAP_IDS.includes('c_look01'));
  assert.ok(registerCustomMap({ id: 'c_look01', name: 'New', from: 'hubplaza', walls: w, style: 'ice', colors: { gold: '#102030' }, hidden: true }));
  assert.equal(MAPS.c_look01.style, 'ice'); assert.equal(MAPS.c_look01.theme.gold, 0x102030); assert.notEqual(MAPS.hubplaza.theme.gold, 0x102030, 'the base map is untouched');
  assert.ok(!TEAM_MAP_IDS.includes('c_look01'), 'a draft is not in the pick list');
  hideCustomMap('c_look01');
}

// saved maps keep their pieces as compact text: every piece (every kind, ceilings, tints) comes back as it went in
for (const id of MAP_IDS) assert.deepEqual(unpackWalls(packWalls(MAPS[id].walls)), MAPS[id].walls, `${id}: packed pieces`);
{
  const odd = [{ minX: -2, maxX: 2, minZ: -1.25, maxZ: 1, h: 3, kind: 'shield', tint: '#a1b2c3' }, { minX: 0, maxX: 6, minZ: 0, maxZ: 2, h: 2, kind: 'ramp', ramp: 'nz', y0: 0 }, { minX: 0, maxX: 6, minZ: 3, maxZ: 5, h: 4, kind: 'walkway', y0: 2.5, roof: true }, { minX: 1, maxX: 2, minZ: 1, maxZ: 2, h: 1, kind: 'low' }];
  assert.deepEqual(unpackWalls(packWalls(odd)), odd);
  assert.ok(packWalls(MAPS.dust2.walls).length < 190000, 'Dust 2 packs small');
  assert.deepEqual(unpackWalls(''), []);
}

// the map editor round trip: every built-in map (Dust 2 with its thousands of pieces, ceilings included, too) can be copied to a custom map, saved, registered and
// saved again without a piece changing, and a custom map made from a retired map id lands on the map that replaced it
for (const id of MAP_IDS.filter((i) => !MAPS[i].range && !MAPS[i].custom)) {
  const m = MAPS[id];
  const post = { from: id, name: 'Round trip', walls: m.walls.map((w) => ({ ...w })), ...(m.ffa ? { ffaSpawns: m.ffaSpawns } : { spawns: m.spawns }) };
  const c = cleanCustomMap(post, MAPS);
  assert.ok(!c.error, `${id}: ${c.error}`);
  assert.equal(c.walls.length, m.walls.length, `${id}: the editor drops no piece`);
  m.walls.forEach((w, i) => { for (const k of ['minX', 'maxX', 'minZ', 'maxZ', 'h']) assert.ok(Math.abs(c.walls[i][k] - w[k]) < 0.0051, `${id} piece ${i} ${k}: ${c.walls[i][k]} vs ${w[k]}`); assert.equal(c.walls[i].kind, w.kind); assert.equal(c.walls[i].ramp, w.ramp); assert.equal(c.walls[i].roof, w.roof); assert.equal(c.walls[i].y0, w.y0); });
  assert.ok(registerCustomMap({ id: 'c_rt' + id.slice(0, 4).padEnd(4, 'x'), name: c.name, from: c.from, rev: m.visual && m.visual.rev, walls: c.walls, spawns: c.spawns, ffaSpawns: c.ffaSpawns }), `${id} registers as a custom map`);
  const rid = 'c_rt' + id.slice(0, 4).padEnd(4, 'x');
  assert.deepEqual(MAPS[rid].visual, m.visual, `${id}: a copy keeps the map's real model (if it has one)`);
  assert.equal(MAPS[rid].style, m.style, `${id}: a copy keeps its textures`); assert.equal(MAPS[rid].size, m.size); assert.equal(MAPS[rid].walls.length, m.walls.length);
  const c2 = cleanCustomMap({ from: rid.startsWith('c_') ? id : id, name: 'again', walls: MAPS[rid].walls, ...(m.ffa ? { ffaSpawns: MAPS[rid].ffaSpawns } : { spawns: MAPS[rid].spawns }) }, MAPS);
  assert.deepEqual(c2.walls, c.walls, `${id}: saving a loaded copy changes nothing`);
  hideCustomMap(rid);
}
assert.ok(registerCustomMap({ id: 'c_legacy', name: 'Old', from: 'necropolis', walls: [{ minX: -2, maxX: 2, minZ: -1, maxZ: 1, h: 3, kind: 'cover' }] }) && MAPS.c_legacy.from === 'dust2' && MAPS.c_legacy.ffa, 'a custom map made on a retired map moves to its replacement');
hideCustomMap('c_legacy');
console.log('maps: ok');
