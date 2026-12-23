// Shared deterministic simulation. Used by the server (authoritative) and the
// browser client (prediction), so both must stay free of DOM / Node APIs.

export const VERSION = '0.31.2'; // bump on every release; the page warns when main.js and the server differ
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export let PLAYER_R = 0.45;
export const PLAYER_H = 1.8;
export const EYE_H = 1.6;
// Crouching: slower, lower eyes and a smaller hitbox (no jumping while crouched).
export let CROUCH_H = 1.4;
export let CROUCH_EYE = 1.25;
export let CROUCH_SPEED = 0.75;
const EYE_EASE = 1 - Math.exp(-16 / 60), CROUCH_EASE = 1 - Math.exp(-9 / 60);
export const eyeH = (p) => (p.crouch ? CROUCH_EYE : EYE_H);
// What a shot can hit is the body itself (hitshape.js); these two make it a little thicker all round, in metres
export let HIT_PAD = 0.02, HEAD_PAD = 0.02;
export let MOVE_SPEED = 7;
export let JUMP_V = 7.5;
export let GRAVITY = 22;
export let MAX_HP = 150;
// Round / match rules (live: game.js reads them every tick)
export let WIN_ROUNDS = 3;        // rounds to win a team match
export let ROUND_TIME = 90;       // seconds per round
export let ROUND_START_FREEZE = 3; // countdown before every round (the first round of a match waits 2 s longer)
export let ROUND_END_TIME = 3.5;  // pause after a round
export let FFA_KILLS = 20;        // first to this many kills wins a free-for-all
export let FFA_TIME = 300;        // or the best score after this many seconds
export let RESPAWN_TIME = 3;      // free-for-all respawn delay
export let SPAWN_PROTECT = 1.5;   // free-for-all spawn protection
export let HAZARD_DPS = 14;       // damage per second standing in lava / fire
// Bot behaviour numbers (BOT_LEVELS sets how good the aim is; these shape how it looks)
export let BOT_REACT = 0.15;      // seconds a bot needs to see you before it shoots
export let BOT_REACT_SLOW = 0.5;  // extra reaction seconds for the worst aim
export let BOT_NOISE_YAW = 0.08;  // aim wobble (radians) of the worst aim, sideways
export let BOT_NOISE_PITCH = 0.05; // and up / down
export let BOT_TURN = 12;         // how fast a bot turns its view (base)
export let BOT_NEAR = 7;          // bots back off when closer than this (m)
export let BOT_FAR = 13;          // and walk closer when farther than this (m)

export let FIRE_INTERVAL = 0.5; // one shot every half second
export let SHOT_LIMIT = 0;      // shots at the start of every round / life; 0: no limit (called AMMO_START when every match had one: limits saved under that name do not count any more)
export let AMMO_KILL = 5;       // bonus rounds for a kill
export let AMMO_MAX = 30;       // cap
export let BODY_DMG = 22;
export let HEAD_DMG = 45;
export let RANGE = 100;

export const SPELLS = {
  dash: { name: 'Dash', cd: 5, cost: 1, desc: 'Burst of speed in your move direction: {dist}m in {time}s.' },
  shield: { name: 'Shield', cd: 14, cost: 2, desc: 'Take {reduce}% less damage for {time}s.' },
  heal: { name: 'Heal', cd: 18, cost: 2, desc: 'Instantly restore {amount} HP.' },
  shockwave: { name: 'Shockwave', cd: 10, cost: 2, aim: true, desc: 'Press, then shoot: the enemy you hit within {range}m is pushed straight back at {push}m/s for {time}s. No damage.' },
  pushback: { name: 'Pushback', cd: 10, cost: 2, desc: 'Blast that shoves every enemy within {radius}m away from you. No damage.' },
  bind: { name: 'Bind', cd: 11, cost: 2, buff: true, desc: 'Press, then shoot: the shot roots the enemy it hits for {time}s ({window}s to use it).' },
  firepool: { name: 'Fire Pool', cd: 14, cost: 2, aim: true, desc: 'Press, then shoot: ignites the ground where it lands (up to {range}m), {radius}m wide, burns enemies for {time}s ({dps} damage per second).' },
  nova: { name: 'Frost Nova', cd: 12, cost: 2, desc: 'Blast within {radius}m: {damage} damage and {slow}s slow on enemies.' },
  barbed: { name: 'Barbed Shots', cd: 14, cost: 1, buff: true, desc: 'Press, then shoot: for {window}s your hits make the target bleed for {time}s, {dps} damage per second (x{moving} when moving).' },
  blink: { name: 'Blink', cd: 9, cost: 2, desc: 'Teleport {dist}m forward where you look (stops at walls).' },
  grapple: { name: 'Grapple', cd: 8, cost: 2, aim: true, desc: 'Press, then shoot a wall: hooks it and pulls you there (up to {range}m), at {speed}m/s.' },
  smoke: { name: 'Smoke', cd: 14, cost: 1, aim: true, desc: 'Press, then shoot: a smoke cloud where it lands. {radius}m wide. Blocks sight for {time}s.' },
  decoy: { name: 'Decoy', cd: 16, cost: 1, aim: true, desc: 'Press, then shoot: a fake copy of you appears where it lands for {time}s. Enemy shots at it are wasted.' },
  slowtrap: { name: 'Slow Trap', cd: 12, cost: 1, aim: true, desc: 'Press, then shoot: plants a mine where it lands (max {max}). The first enemy to step on it is slowed for {slow}s.' },
  mark: { name: 'Mark', cd: 14, cost: 1, aim: true, desc: 'Press, then shoot: the enemy you hit is seen by your team through walls for {time}s.' },
  gravity: { name: 'Gravity Well', cd: 16, cost: 2, aim: true, desc: 'Press, then shoot: a field where it lands pulls everything within {radius}m to its centre for {time}s and slows enemies.' },
  polymorph: { name: 'Polymorph', cd: 18, cost: 2, aim: true, desc: 'Press, then shoot: turns the enemy you hit into a ram for {time}s. They can move but cannot shoot or use skills.' },
  overcharge: { name: 'Overcharge', cd: 14, cost: 2, buff: true, desc: 'Press, then shoot: that shot deals {mult}x damage ({window}s to use it).' },
};
// `buff: true` skills (Bind / Barbed / Overcharge) are armed the same way, but the shot is a normal pistol shot (uses ammo) that carries the buff; the cooldown starts when it is fired.
// `aim: true` skills are armed with their key, then fired by your next shot (no ammo used). The rest cast instantly,
// except Bind / Barbed / Overcharge, which buff your next shot.
// Skill points: you pick 3 skills but can only spend this many points on them.
export let LOADOUT_BUDGET = 5;
export const loadoutCost = (ids) => ids.reduce((a, id) => a + (SPELLS[id] ? SPELLS[id].cost : 9), 0);

export const SLOT_KEYS = ['Q', 'E', 'R'];
export const SLOT_COUNT = 3;
export const DEFAULT_LOADOUT = ['dash', 'heal', 'shield'];

// Five gods, all of them fighters from afar. They play exactly the same (same health, same speed, shots land the instant you fire); each only looks different and shoots something
// different. Ares, who fights with a blade, rests:
// his body and his fire are still in the files (art/gods, knight.js, godshots.js); he would need his line here, a sound in soundcat.js and his place in modeledit.js and pack-fleche.mjs.
// greek: the name as a vase painter wrote it. shot: what the god shoots (godshots.js draws it by the god's key). glow: the colour of the god's power.
export const MODELS = {
  zeus: { name: 'Zeus', greek: '\u0396\u0395\u03a5\u03a3', of: 'Sky and storm', shot: 'Lightning', glow: '#9fdcff', hp: 150, speed: 7, healMult: 1, blurb: 'Lightning from his bare hands' },
  poseidon: { name: 'Poseidon', greek: '\u03a0\u039f\u03a3\u0395\u0399\u0394\u03a9\u039d', of: 'Sea and earthquake', shot: 'Sea lance', glow: '#3fe0c8', hp: 150, speed: 7, healMult: 1, blurb: 'A lance of seawater from his trident' },
  athena: { name: 'Athena', greek: '\u0391\u0398\u0397\u039d\u0391', of: 'Wisdom and war', shot: 'Lance of light', glow: '#ffd777', hp: 150, speed: 7, healMult: 1, blurb: 'Golden light from the tip of her spear' },
  hades: { name: 'Hades', greek: '\u0391\u0399\u0394\u0397\u03a3', of: 'The underworld', shot: 'Soul fire', glow: '#b48cff', hp: 150, speed: 7, healMult: 1, blurb: 'The cold fire of the dead from his bident' },
  artemis: { name: 'Artemis', greek: '\u0391\u03a1\u03a4\u0395\u039c\u0399\u03a3', of: 'Moon and hunt', shot: 'Silver arrow', glow: '#e4ecff', hp: 150, speed: 7, healMult: 1, blurb: 'Shoots arrows of moonlight' },
};
export const DEFAULT_MODEL = 'zeus';
export const SIDES = { blue: { name: 'Blue', short: 'Blue', team: 0 }, red: { name: 'Red', short: 'Red', team: 1 } };
/** The god a player is: whoever they picked, on either team (the team shows in the colour of their light and name). */
export function modelForTeam(key) { return Object.hasOwn(MODELS, key) ? key : DEFAULT_MODEL; }

// Status tuning (shared so the client HUD and server agree)
export let SLOW_FACTOR = 0.55;

// ---------------------------------------------------------------- map
// Map layouts live in maps.js. The sim works on ONE "current" map at a time (WALLS / HAZARDS):
// the server calls useMap(room.mapId) before it steps a room, the browser calls it once on join.
import { rayBody, headOf } from './hitshape.js';
import { skinFor, skinOpen, skinsOf } from './skins.js';
import { MAPS, MAP_IDS, DEFAULT_MAP, TEAM_MAP_IDS, FFA_MAP_IDS, registerCustomMap, hideCustomMap, MAX_CUSTOM_MAPS, WALKWAY_MIN, RAMP_DIRS, cleanWallPiece } from './maps.js';
import { gateFrac, gateBox, gateDoneAt } from './gate.js';
export { gateFrac, gateBox, gateDoneAt };
export { WALKWAY_MIN, RAMP_DIRS, cleanWallPiece, MAPS, MAP_IDS, DEFAULT_MAP, TEAM_MAP_IDS, FFA_MAP_IDS, registerCustomMap, hideCustomMap, MAX_CUSTOM_MAPS };
export const SHIELD_WALL_H = 3.5;
export let WALLS = MAPS[DEFAULT_MAP].walls;
export let HAZARDS = MAPS[DEFAULT_MAP].hazards;
export let ARENA = MAPS[DEFAULT_MAP].size; // half-extent of the current map's square arena (metres)
let RIM = MAPS[DEFAULT_MAP].round || 0, RIM_H = MAPS[DEFAULT_MAP].rimH || 0; // a round arena: its radius (0 = the square edge) and the height of the wall around it
let curMap = DEFAULT_MAP;
let curDef = MAPS[DEFAULT_MAP];
export function useMap(id) {
  if (id !== curMap || (MAPS[id] && MAPS[id] !== curDef)) {
    const m = MAPS[id] || MAPS[DEFAULT_MAP];
    curMap = MAPS[id] ? id : DEFAULT_MAP;
    WALLS = m.walls;
    HAZARDS = m.hazards;
    ARENA = m.size;
    RIM = m.round || 0; RIM_H = m.rimH || 0;
    curDef = m;
  }
  syncGrid(); // an edited map (same id, new pieces) gets a fresh index
}

// A big map (Dust2 has over a thousand pieces) is indexed in a coarse grid so a move, a floor lookup or a shot only looks at the pieces
// near it. Small maps are scanned as before. The index is rebuilt when the pieces change.
// Gates (pieces with a `gate`) move: the sim works on a copy of the map's pieces in which every gate is a live box that setGateTime() reshapes
// (the map's own pieces are never touched, so saving, the editor and the nav grid keep seeing the closed gate). A gate only ever shrinks or lifts
// inside its closed footprint, so the grid index built from the closed boxes stays valid.
const GRID_CELL = 4, GRID_PAD = 1.2, GRID_MIN = 30;
const GRIDS = new WeakMap();
const DERIVED = new WeakMap(); // the map's piece list -> { sig, walls, gates }
let GRID = null;
let GATES = []; // the live gate boxes of the current map: { ...piece, _b: the map's own piece }
let GATE_T = -1;
const wallSig = (W) => { let s = W.length; for (const w of W) s += w.minX * 3 + w.maxX * 5 + w.minZ * 7 + w.maxZ * 11 + w.h * 13 + (w.y0 || 0) * 17 + (w.ramp ? 19 : 0) + (w.disc ? 29 : 0) + (w.gate ? 23 + w.gate.open + w.gate.dur * 3 : 0); return s; };
function syncGrid() {
  const base = curDef.walls;
  const bsig = wallSig(base) + ARENA * 1000;
  let dv = DERIVED.get(base);
  if (!dv || dv.sig !== bsig) {
    const walls = base.some((w) => w.gate) ? base.map((w) => (w.gate ? { ...w, _b: w } : w)) : base;
    dv = { sig: bsig, walls, gates: walls === base ? [] : walls.filter((w) => w._b) };
    DERIVED.set(base, dv);
  }
  WALLS = dv.walls; GATES = dv.gates;
  if (GATES.length) applyGates();
  if (WALLS.length < GRID_MIN) { GRID = null; return; }
  const sig = dv.sig;
  let g = GRIDS.get(WALLS);
  if (!g || g.sig !== sig) {
    const o = -ARENA - 4, n = Math.ceil((2 * ARENA + 8) / GRID_CELL), lists = Array.from({ length: n * n }, () => []);
    const idx = Array.from({ length: n * n }, () => []);
    WALLS.forEach((w, k) => {
      const x0 = Math.max(0, Math.floor((w.minX - GRID_PAD - o) / GRID_CELL)), x1 = Math.min(n - 1, Math.floor((w.maxX + GRID_PAD - o) / GRID_CELL));
      const z0 = Math.max(0, Math.floor((w.minZ - GRID_PAD - o) / GRID_CELL)), z1 = Math.min(n - 1, Math.floor((w.maxZ + GRID_PAD - o) / GRID_CELL));
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) { lists[iz * n + ix].push(w); idx[iz * n + ix].push(k); }
    });
    g = { sig, o, n, lists, idx, stamp: new Uint32Array(WALLS.length), tick: 0, walls: WALLS };
    GRIDS.set(WALLS, g);
  }
  GRID = g;
}
/** Set the gate clock (seconds since the round went live, -1 = closed) and reshape every gate of the current map. */
export function setGateTime(t) {
  GATE_T = t;
  if (GATES.length) applyGates();
}
function applyGates() {
  for (const w of GATES) {
    const b = w._b, e = gateBox(b, b.gate, gateFrac(b.gate, GATE_T));
    if (e.off) { w.minX = w.maxX = w.minZ = w.maxZ = 1e5; w.h = 0.1; w.y0 = 0; continue; } // fully open and out of the way
    w.minX = e.minX; w.maxX = e.maxX; w.minZ = e.minZ; w.maxZ = e.maxZ; w.h = e.h; w.y0 = e.y0;
  }
}
/** The gate clock now, and whether the current map has gates. */
export const gateTime = () => GATE_T;
export const hasGates = () => GATES.length > 0;
/** The gates of the current map as the map data has them: [{ open, dur, dir }]. */
export const gateList = () => GATES.map((w) => w._b.gate);
/** Seconds on the gate clock when every gate of the current map is open (0 without gates). */
export const gatesOpenAt = () => gateDoneAt(gateList());
/** Are all gates of the current map fully open at clock t? (A map without gates is always open.) */
export const gatesOpen = (t) => t >= 0 && t >= gatesOpenAt() - 1e-9;

/** The pieces that can touch a point (all of them on a small map). */
function wallsNear(x, z) {
  if (!GRID) return WALLS;
  const ix = Math.floor((x - GRID.o) / GRID_CELL), iz = Math.floor((z - GRID.o) / GRID_CELL);
  if (ix < 0 || iz < 0 || ix >= GRID.n || iz >= GRID.n) return WALLS;
  return GRID.lists[iz * GRID.n + ix];
}

/** Team spawn for the current map (team 1 is team 0 rotated 180 degrees). */
export function spawnPoint(team, slot) {
  const list = curDef.spawns || [{ x: 0, z: 0, yaw: 0 }];
  const s = list[slot % list.length];
  if (team !== 0 && curDef.spawns2 && curDef.spawns2.length) { const e = curDef.spawns2[slot % curDef.spawns2.length]; return { x: e.x, z: e.z, yaw: e.yaw || 0 }; } // an imported map lists its second team's spawns
  return team === 0 ? { x: s.x, z: s.z, yaw: s.yaw } : { x: -s.x, z: -s.z, yaw: s.yaw + Math.PI };
}

/** Free-for-all spawn points of the current map (index wraps). */
export function ffaSpawn(i) {
  const list = curDef.ffaSpawns || [{ x: 0, z: 0 }];
  const s = list[i % list.length];
  return { x: s.x, z: s.z };
}
export const ffaSpawnCount = () => (curDef.ffaSpawns || []).length || 1;

// ---------------------------------------------------------------- movement
// A wall is a box from `y0` (default 0, the ground) to `h`. A walkway is a box with y0 > 0 (players walk under it and stand on it);
// a ramp (`ramp`: 'px' | 'nx' | 'pz' | 'nz', the way it rises) slopes from y0 at its low end to h at its high end and is solid below.
export const STEP_UP = 0.45; // how much higher than the feet a ramp can be and still be walked onto
export const STEP_DECK = 0.45; // a deck (walkway) edge that is a little higher than the feet is stepped onto like a ramp (where ramp rows meet a deck)
const stepOf = (w) => (w.ramp ? STEP_UP : w.y0 ? STEP_DECK : 0.05);
/** Height of a wall's top surface at (x, z) (the point is clamped into the footprint). */
export function wallTop(w, x, z) {
  if (!w.ramp) return w.h;
  const lo = w.y0 || 0;
  const cx = Math.min(Math.max(x, w.minX), w.maxX), cz = Math.min(Math.max(z, w.minZ), w.maxZ);
  let u;
  switch (w.ramp) {
    case 'px': u = (cx - w.minX) / (w.maxX - w.minX); break;
    case 'nx': u = (w.maxX - cx) / (w.maxX - w.minX); break;
    case 'pz': u = (cz - w.minZ) / (w.maxZ - w.minZ); break;
    default: u = (w.maxZ - cz) / (w.maxZ - w.minZ);
  }
  return lo + (w.h - lo) * u;
}
/** Is the point over a piece's footprint? Pieces marked `disc` are round pillars: a circle inside their square. */
const over = (w, x, z) => (w.disc ? Math.hypot(x - (w.minX + w.maxX) / 2, z - (w.minZ + w.maxZ) / 2) <= (w.maxX - w.minX) / 2 : x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ);
/** The spot of a piece's footprint nearest to (x, z), into _c. */
const _c = { x: 0, z: 0 };
function nearest(w, x, z) {
  if (w.disc) {
    const mx = (w.minX + w.maxX) / 2, mz = (w.minZ + w.maxZ) / 2, d = Math.hypot(x - mx, z - mz), k = d > 1e-9 ? Math.min(1, (w.maxX - w.minX) / 2 / d) : 0;
    _c.x = mx + (x - mx) * k; _c.z = mz + (z - mz) * k;
  } else { _c.x = Math.min(Math.max(x, w.minX), w.maxX); _c.z = Math.min(Math.max(z, w.minZ), w.maxZ); }
  return _c;
}
/** Height of a wall's underside (0 for anything that reaches the ground, ramps included). */
const wallBottom = (w) => (w.ramp ? 0 : w.y0 || 0);

/** Height of the floor under a point for something at height y (the ground, a kerb, a ramp or a walkway it can step onto). */
export function floorAt(x, z, y) {
  let f = 0;
  for (const w of wallsNear(x, z)) {
    if (!over(w, x, z)) continue;
    const top = wallTop(w, x, z);
    if (top > f && y >= top - (w.ramp ? STEP_UP : w.y0 ? STEP_DECK : 0.02)) f = top;
  }
  return f;
}

/** The height a spawn at (x, z) stands on: the top of a ramp or walkway there (a map may spread spawns over raised floors), else the ground. */
export function spawnHeight(x, z) {
  let f = 0;
  for (const w of wallsNear(x, z)) {
    if (!(w.ramp || w.y0) || w.roof || x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue; // (a ceiling over the spawn is not a floor)
    const top = wallTop(w, x, z);
    if (top > f) f = top;
  }
  return f;
}

/** Keep a body (or a spot, with `r` metres to spare) inside the arena's edge: the square, and the circle when the arena is round. Changes and returns `p`. */
export function keepInArena(p, r = PLAYER_R) {
  const lim = ARENA - r;
  p.x = Math.min(Math.max(p.x, -lim), lim); p.z = Math.min(Math.max(p.z, -lim), lim);
  if (RIM) { const d = Math.hypot(p.x, p.z), R = RIM - r; if (d > R) { p.x *= R / d; p.z *= R / d; } }
  return p;
}

export function resolveWalls(p) {
  for (let iter = 0; iter < 2; iter++) {
    for (const w of wallsNear(p.x, p.z)) {
      const { x: cx, z: cz } = nearest(w, p.x, p.z);
      const top = w.ramp ? wallTop(w, cx, cz) : w.h;
      if (p.y >= top - stepOf(w)) continue; // feet above the top (or able to step onto it): no horizontal collision
      if (w.y0 && !w.ramp && p.y + PLAYER_H <= w.y0 + 0.05) continue; // walking under a walkway
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= PLAYER_R * PLAYER_R) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = (PLAYER_R - d) / d;
        p.x += dx * push;
        p.z += dz * push;
      } else if (w.disc) { // centre inside a round pillar: straight out
        const mx = (w.minX + w.maxX) / 2, mz = (w.minZ + w.maxZ) / 2, d = Math.hypot(p.x - mx, p.z - mz), R = (w.maxX - w.minX) / 2 + PLAYER_R;
        p.x = mx + (d > 1e-6 ? (p.x - mx) / d : 1) * R; p.z = mz + (d > 1e-6 ? (p.z - mz) / d : 0) * R;
      } else {
        // centre inside the box: push out along the shallowest axis
        const l = p.x - w.minX, r = w.maxX - p.x, t = p.z - w.minZ, b = w.maxZ - p.z;
        const m = Math.min(l, r, t, b);
        if (m === l) p.x = w.minX - PLAYER_R;
        else if (m === r) p.x = w.maxX + PLAYER_R;
        else if (m === t) p.z = w.minZ - PLAYER_R;
        else p.z = w.maxZ + PLAYER_R;
      }
    }
  }
  const lim = ARENA - PLAYER_R;
  keepInArena(p);
  // The arena clamp can shove a player back into a wall that sits less than a body width from the boundary
  // (the wall pushes them out through the edge, the clamp pulls them back in): leave through the nearest free side instead.
  for (let iter = 0; iter < 4; iter++) {
    const w = wallOverlap(p);
    if (!w) break;
    let best = null, bd = Infinity;
    for (const [nx, nz] of [[w.minX - PLAYER_R, p.z], [w.maxX + PLAYER_R, p.z], [p.x, w.minZ - PLAYER_R], [p.x, w.maxZ + PLAYER_R]]) {
      if (Math.abs(nx) > lim + 1e-6 || Math.abs(nz) > lim + 1e-6 || (RIM && Math.hypot(nx, nz) > RIM - PLAYER_R + 1e-6)) continue;
      const d = Math.abs(nx - p.x) + Math.abs(nz - p.z);
      if (d >= bd) continue;
      const ox = p.x, oz = p.z;
      p.x = nx; p.z = nz;
      const free = !wallOverlap(p);
      p.x = ox; p.z = oz;
      if (free) { best = [nx, nz]; bd = d; }
    }
    if (!best) break;
    p.x = best[0]; p.z = best[1];
  }
}

/**
 * Make sure a body is not stuck inside anything solid: the last step of every move, teleport, pull and spawn.
 * 1. a head that went a little way into the underside of a walkway ducks back under it,
 * 2. otherwise the body is moved to the nearest free spot (rings of growing radius around it, inside the arena).
 * Returns true when the player had to be moved.
 */
export function unstick(p) {
  if (!wallOverlap(p)) return false;
  for (let iter = 0; iter < 3; iter++) {
    const w = wallOverlap(p);
    if (!w) return true;
    if (w.y0 && !w.ramp && p.y < w.y0 && p.y + PLAYER_H > w.y0 && p.y + PLAYER_H - w.y0 < 0.6 && w.y0 - PLAYER_H >= floorAt(p.x, p.z, 0) - 0.01) {
      p.y = Math.max(0, w.y0 - PLAYER_H); // head in the ceiling: duck
      if (p.vy > 0) p.vy = 0;
    } else {
      const ox = p.x, oz = p.z;
      let found = false;
      for (let r = 0.1; r <= 8 && !found; r += 0.15) {
        const n = Math.max(8, Math.ceil(r * 12));
        for (let k = 0; k < n && !found; k++) {
          const a = (k / n) * Math.PI * 2;
          p.x = ox + Math.cos(a) * r; p.z = oz + Math.sin(a) * r; keepInArena(p);
          if (!wallOverlap(p)) found = true;
        }
      }
      // deep inside a big block (Dust 2 has large solid masses): look farther out, in coarser steps; failing that, back to the nearest spawn
      for (let r = 8; r <= 24 && !found; r += 0.5) {
        const n = Math.ceil(r * 8);
        for (let k = 0; k < n && !found; k++) {
          const a = (k / n) * Math.PI * 2;
          p.x = ox + Math.cos(a) * r; p.z = oz + Math.sin(a) * r; keepInArena(p);
          if (!wallOverlap(p)) found = true;
        }
      }
      if (!found && toNearestSpawn(p, ox, oz)) found = true;
      for (let r = 24; r <= ARENA * 1.5 && !found; r += 0.5) {
        const n = Math.ceil(r * 8);
        for (let k = 0; k < n && !found; k++) {
          const a = (k / n) * Math.PI * 2;
          p.x = ox + Math.cos(a) * r; p.z = oz + Math.sin(a) * r; keepInArena(p);
          if (!wallOverlap(p)) found = true;
        }
      }
      if (!found) { p.x = ox; p.z = oz; return true; }
    }
  }
  return true;
}

/** Put a buried player on the free spawn nearest to (x, z), standing on whatever floor is there. Returns false when no spawn is free. */
function toNearestSpawn(p, x, z) {
  const t = curDef.spawns || [];
  const list = curDef.ffaSpawns || [...t, ...(curDef.spawns2 || t.map((s) => ({ x: -s.x, z: -s.z })))];
  const order = list.slice().sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2));
  for (const s of order) {
    p.x = s.x; p.z = s.z; p.y = spawnHeight(s.x, s.z); p.vx = p.vy = p.vz = 0;
    if (!wallOverlap(p)) return true;
  }
  return false;
}

/** The first wall the player's body (circle of PLAYER_R) overlaps at its current height, or null. */
function wallOverlap(p) {
  for (const w of wallsNear(p.x, p.z)) {
    const { x: cx, z: cz } = nearest(w, p.x, p.z);
    const top = w.ramp ? wallTop(w, cx, cz) : w.h;
    if (p.y >= top - stepOf(w)) continue;
    if (w.y0 && !w.ramp && p.y + PLAYER_H <= w.y0 + 0.05) continue;
    const dx = p.x - cx, dz = p.z - cz;
    if (dx * dx + dz * dz < (PLAYER_R - 0.02) * (PLAYER_R - 0.02)) return w;
  }
  return null;
}

/**
 * Advance one player by `dt`.
 * p:   { x,y,z, vx,vy,vz, dvx,dvz,dashT }
 * inp: { mx, mz, yaw, jump }   mx: +1 = right, mz: +1 = forward
 */
export function stepPlayer(p, inp, dt) {
  p.px = p.x; p.py = p.y; p.pz = p.z; p.peh = p.eh ??= eyeH(p); p.ck ??= p.crouch ? 1 : 0; // where this step started: the picture and the shots lie between the two
  const s = Math.sin(inp.yaw), c = Math.cos(inp.yaw);
  let wx = -s * inp.mz + c * inp.mx;
  let wz = -c * inp.mz - s * inp.mx;
  const l = Math.hypot(wx, wz);
  if (l > 1) { wx /= l; wz /= l; }

  // status effects: rooted = cannot move, jump or dash; slowed = reduced speed
  const rooted = (p.rootT || 0) > 0;
  if (rooted) { wx = 0; wz = 0; p.dashT = 0; p.dvx = 0; p.dvz = 0; }
  p.crouch = !!inp.crouch;
  p.eh += (eyeH(p) - p.eh) * EYE_EASE; p.ck += ((p.crouch ? 1 : 0) - p.ck) * CROUCH_EASE; if (p.ck < 0.002) p.ck = 0; else if (p.ck > 0.998) p.ck = 1; // the eye and the body go down over a few steps, the same way everywhere
  const speed = (p.speed || MOVE_SPEED) * ((p.slowT || 0) > 0 ? SLOW_FACTOR : 1) * (p.crouch ? CROUCH_SPEED : 1);
  if (p.rootT > 0) p.rootT = Math.max(0, p.rootT - dt);
  if (p.slowT > 0) p.slowT = Math.max(0, p.slowT - dt);

  const floor = floorAt(p.x, p.z, p.y);
  const grounded = p.y <= floor + 0.01 && p.vy <= 0;
  const k = Math.min(1, (grounded ? 16 : 3) * dt);
  p.vx += (wx * speed - p.vx) * k;
  p.vz += (wz * speed - p.vz) * k;
  let jumped = false;
  if (inp.jump && grounded && !rooted && !p.crouch) { p.vy = JUMP_V; jumped = true; }
  p.vy -= GRAVITY * dt;

  let ny = p.y + p.vy * dt;
  const nf = floorAt(p.x, p.z, p.y);
  if (ny <= nf) { ny = nf; p.vy = 0; }
  if (p.vy > 0) { // head against the underside of a walkway
    for (const w of wallsNear(p.x, p.z)) {
      if (!w.y0 || w.ramp || p.x < w.minX || p.x > w.maxX || p.z < w.minZ || p.z > w.maxZ) continue;
      if (p.y + PLAYER_H <= w.y0 + 0.02 && ny + PLAYER_H > w.y0) { ny = w.y0 - PLAYER_H; p.vy = 0; }
    }
  }
  p.y = ny;

  p.x += p.vx * dt;
  p.z += p.vz * dt;
  if (p.dashT > 0) {
    p.x += p.dvx * dt;
    p.z += p.dvz * dt;
    p.dashT -= dt;
    if (p.dashT <= 0) { p.dashT = 0; p.dvx = 0; p.dvz = 0; }
  }
  resolveWalls(p);
  // stay glued to a ramp (up and down) and step onto kerbs while walking
  if (grounded && !jumped && p.vy <= 0) {
    const f2 = floorAt(p.x, p.z, p.y + STEP_UP);
    if (f2 !== p.y && Math.abs(f2 - p.y) <= STEP_UP + 0.02) p.y = f2;
  }
  unstick(p); // never end a step inside a wall, whatever pushed us there
}

// ---------------------------------------------------------------- rays
export function lookDir(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

const _t = { min: 0, max: 0 };
function slab(o, d, mn, mx) {
  if (Math.abs(d) < 1e-9) return o >= mn && o <= mx;
  let t1 = (mn - o) / d, t2 = (mx - o) / d;
  if (t1 > t2) { const x = t1; t1 = t2; t2 = x; }
  if (t1 > _t.min) _t.min = t1;
  if (t2 < _t.max) _t.max = t2;
  return _t.min <= _t.max;
}

/** Distance along the ray to one piece, or Infinity. */
function hitWall(w, ox, oy, oz, dx, dy, dz, maxT) {
  _t.min = 0; _t.max = maxT;
  if (!slab(ox, dx, w.minX, w.maxX)) return Infinity;
  if (!slab(oy, dy, w.ramp ? 0 : w.y0 || 0, w.h)) return Infinity;
  if (!slab(oz, dz, w.minZ, w.maxZ)) return Infinity;
  if (w.disc) { // a round pillar: the part of the ray that is inside the upright cylinder as well
    const mx = ox - (w.minX + w.maxX) / 2, mz = oz - (w.minZ + w.maxZ) / 2, r = (w.maxX - w.minX) / 2, a = dx * dx + dz * dz, b = mx * dx + mz * dz, c = mx * mx + mz * mz - r * r;
    if (a < 1e-12) { if (c > 0) return Infinity; } else {
      const q = b * b - a * c; if (q < 0) return Infinity;
      const e = Math.sqrt(q); _t.min = Math.max(_t.min, (-b - e) / a); _t.max = Math.min(_t.max, (-b + e) / a); if (_t.min > _t.max) return Infinity;
    }
  }
  let t = _t.min;
  if (w.ramp) { // inside the box, but only solid below the slope: find where the ray goes under it
    const f = (tt) => oy + dy * tt - wallTop(w, ox + dx * tt, oz + dz * tt);
    const fa = f(_t.min), fb = f(_t.max);
    if (fa > 0) { if (fb >= 0) return Infinity; t = _t.min + (_t.max - _t.min) * fa / (fa - fb); }
  }
  return t;
}
/** Distance to the nearest wall along the ray, or Infinity. */
export function rayWalls(ox, oy, oz, dx, dy, dz, maxT) {
  let best = Infinity;
  const G = GRID;
  if (G) {
    const n = G.n, o = G.o;
    let ix = Math.floor((ox - o) / GRID_CELL), iz = Math.floor((oz - o) / GRID_CELL);
    if (ix >= 0 && iz >= 0 && ix < n && iz < n) {
      const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
      let tx = Math.abs(dx) < 1e-9 ? Infinity : ((ix + (dx > 0 ? 1 : 0)) * GRID_CELL + o - ox) / dx;
      let tz = Math.abs(dz) < 1e-9 ? Infinity : ((iz + (dz > 0 ? 1 : 0)) * GRID_CELL + o - oz) / dz;
      const ddx = Math.abs(dx) < 1e-9 ? Infinity : GRID_CELL / Math.abs(dx), ddz = Math.abs(dz) < 1e-9 ? Infinity : GRID_CELL / Math.abs(dz);
      const mark = ++G.tick;
      for (;;) {
        const c = iz * n + ix, list = G.lists[c], ids = G.idx[c];
        for (let k = 0; k < list.length; k++) {
          const id = ids[k];
          if (G.stamp[id] === mark) continue;
          G.stamp[id] = mark;
          const t = hitWall(list[k], ox, oy, oz, dx, dy, dz, maxT);
          if (t < best) best = t;
        }
        const next = Math.min(tx, tz);
        if (next > best || next > maxT) break;
        if (tx < tz) { ix += stepX; tx += ddx; } else { iz += stepZ; tz += ddz; }
        if (ix < 0 || iz < 0 || ix >= n || iz >= n) break;
      }
      return best;
    }
  }
  for (const w of WALLS) { const t = hitWall(w, ox, oy, oz, dx, dy, dz, maxT); if (t < best) best = t; }
  return best;
}

/** Like rayWalls but the floor also stops the ray (used for tracers). */
export function rayWorld(ox, oy, oz, dx, dy, dz, maxT) {
  let best = rayWalls(ox, oy, oz, dx, dy, dz, maxT);
  if (dy < 0) {
    const tf = -oy / dy;
    if (tf > 0 && tf < best && tf <= maxT) best = tf;
  }
  if (RIM) { // the wall around a round arena
    const a = dx * dx + dz * dz, b = ox * dx + oz * dz, c = ox * ox + oz * oz - RIM * RIM;
    if (a > 1e-9 && c < 0) { const t = (-b + Math.sqrt(b * b - a * c)) / a; if (t < best && t <= maxT && oy + dy * t < RIM_H) best = t; }
  }
  return best;
}

/** Ray vs. a player: the body as it stands, runs, leans and crouches (hitshape.js). `p`: { x, y, z, model, yaw, pitch, vx, vz, ck }. A custom `radius` (aimed powers) is one plain cylinder over the whole
 *  height instead, wider and easier to hit. Returns {t, head} or null. This is the one routine every shot uses, on the server and on the client. */
export function rayPlayer(ox, oy, oz, dx, dy, dz, p, radius) {
  if (radius === undefined) return dx * dx + dy * dy + dz * dz < 1e-9 ? null : rayBody(ox, oy, oz, dx, dy, dz, p, HIT_PAD, HEAD_PAD);
  const a = dx * dx + dz * dz; if (a < 1e-9) return null;
  const fx = ox - p.x, fz = oz - p.z, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - radius * radius, disc = b * b - 4 * a * c; if (disc < 0) return null;
  const sq = Math.sqrt(disc), top = 1.9 - 0.35 * (p.ck ?? (p.crouch ? 1 : 0)); let t0 = (-b - sq) / (2 * a), t1 = (-b + sq) / (2 * a);
  if (Math.abs(dy) > 1e-9) { const s0 = (p.y - oy) / dy, s1 = (p.y + top - oy) / dy; t0 = Math.max(t0, Math.min(s0, s1)); t1 = Math.min(t1, Math.max(s0, s1)); } else if (oy < p.y || oy > p.y + top) return null;
  return t1 >= 0 && t0 <= t1 ? { t: Math.max(0, t0), head: false } : null;
}
/** `p` was put somewhere (a new round, a respawn): it did not walk there, so there is no step to draw the picture in between. */
export function placed(p) { p.px = p.py = p.pz = p.peh = p.eh = undefined; }
/** Where a player's eye is, `f` of the way (0..1) from the step before last to the last one: the picture is drawn between two steps, and a shot leaves from exactly where the picture was. */
export function eyeAt(p, f = 1) {
  const q = (a, b) => (a === undefined ? b : a + (b - a) * f), eh = p.eh ?? eyeH(p); return { x: q(p.px, p.x), y: q(p.py === undefined ? undefined : p.py + (p.peh ?? eh), p.y + eh), z: q(p.pz, p.z) };
}
export { headOf };



// ---------------------------------------------------------------- character look (cosmetic only)
export const LOOK_PARTS = {
  helm: ['Standard issue', 'Tactical beanie', 'Boonie hat', 'Night-vision goggles', 'Gas mask', 'Ballistic faceguard', 'Cap + shades', 'Beret'], // worn over the body's own head gear
  shoulder: ['None', 'Armour plates', 'Radio + mic', 'Rank tabs', 'Tac light', 'Flag + patch rig'],
  back: ['None', 'Assault pack', 'Sling bag', 'Radio pack', 'Bedroll + canteen', 'Medic bag', 'Rifle case'],
  mat: ['Standard', 'Woodland camo', 'Desert camo', 'Urban grey', 'Night black', 'Arctic white', 'Gold trim', 'Digital camo'], // uniform finish
  gun: ['The god\u2019s own', 'Sun gold', 'Blood red', 'Sea blue', 'Ember', 'Rose dawn', 'Violet', 'Venom', 'Starlight', 'Night fire'], // the colour of your shots, seen by everyone
  fx: ['Thunderclap', 'Sparks', 'Shattered marble', 'Blinding light', 'Laurel leaves', 'Rising shade', 'Gold coins', 'Smoke'], // what everyone sees when YOU get a kill
};
/** The colours behind LOOK_PARTS.gun; null = the god's own (MODELS[god].glow). */
export const SHOT_COLORS = [null, '#ffcf4a', '#ff3040', '#3f9dff', '#ff8424', '#ff7fae', '#a66bff', '#86ff4a', '#eef4ff', '#5b43ff'];
/** The colour of this player's shots. */
export const shotColor = (look) => SHOT_COLORS[look.gun] || skinFor(look.model, look.skin).shot || (MODELS[look.model] || MODELS[DEFAULT_MODEL]).glow;
export const LOOK_PALETTES = {
  c1: ['#2b2f3a', '#8c939f', '#e8e6df', '#4b5a35', '#7a6a48', '#3d4e63', '#8a2b2b', '#b3782d', '#556b2f', '#1b1b1f', '#55616b', '#d6b24a'],
  c2: ['#14161c', '#3a3f4a', '#6b4a2a', '#7a1f24', '#1f3a5a', '#2a4a35', '#3a3326', '#b8bcc4', '#4b5a35', '#8c4a2a', '#222a2a', '#5a5f6b'],
  glow: ['#35e0ff', '#7dff6a', '#ff8a1f', '#ff3b5c', '#c27bff', '#ffe14a', '#ffffff', '#4a8bff'],
};
const HEX = /^#[0-9a-f]{6}$/i;
export const DEFAULT_LOOK = { model: 'zeus', helm: 0, shoulder: 0, back: 0, mat: 0, fx: 0, gun: 0, skin: '', c1: '#8c939f', c2: '#3a3f4a', glow: '#35e0ff' };
const intIn = (v, n, d) => (Number.isInteger(v) && v >= 0 && v < n ? v : d);
/** Any input -> a complete, valid look. */
export function sanitizeLook(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const D = DEFAULT_LOOK;
  const model = typeof r.model === 'string' && Object.hasOwn(MODELS, r.model) ? r.model : D.model;
  return {
    model, skin: skinFor(model, r.skin).id,
    helm: intIn(r.helm, LOOK_PARTS.helm.length, D.helm),
    shoulder: intIn(r.shoulder, LOOK_PARTS.shoulder.length, D.shoulder),
    back: intIn(r.back, LOOK_PARTS.back.length, D.back),
    mat: intIn(r.mat, LOOK_PARTS.mat.length, D.mat),
    fx: intIn(r.fx, LOOK_PARTS.fx.length, D.fx),
    gun: intIn(r.gun, LOOK_PARTS.gun.length, D.gun),
    c1: typeof r.c1 === 'string' && HEX.test(r.c1) ? r.c1.toLowerCase() : D.c1,
    c2: typeof r.c2 === 'string' && HEX.test(r.c2) ? r.c2.toLowerCase() : D.c2,
    glow: typeof r.glow === 'string' && HEX.test(r.glow) ? r.glow.toLowerCase() : D.glow,
  };
}
/** Compact string sent in every snapshot: "helm,shoulder,back,mat,c1,c2,glow,fx,gun,skin" (hex without #). */
export const encodeLook = (l) => `${l.helm},${l.shoulder},${l.back},${l.mat},${l.c1.slice(1)},${l.c2.slice(1)},${l.glow.slice(1)},${l.fx},${l.gun},${l.skin}`;
export function decodeLook(model, str) {
  const p = String(str || '').split(',');
  return sanitizeLook({
    model, helm: Number(p[0]), shoulder: Number(p[1]), back: Number(p[2]), mat: Number(p[3]),
    c1: `#${p[4] || ''}`, c2: `#${p[5] || ''}`, glow: `#${p[6] || ''}`, fx: Number(p[7]), gun: Number(p[8]), skin: p[9] || '',
  });
}
export function randomLook(rnd = Math.random) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const model = pick(Object.keys(MODELS)), dressed = rnd() < 0.35 ? pick(skinsOf(model).filter((q) => q.kind === 'statue' || q.kind === 'outfit')).id : ''; // bots show off a skin now and then
  return sanitizeLook({
    model, skin: dressed,
    helm: Math.floor(rnd() * LOOK_PARTS.helm.length), shoulder: Math.floor(rnd() * LOOK_PARTS.shoulder.length),
    back: Math.floor(rnd() * LOOK_PARTS.back.length), mat: Math.floor(rnd() * LOOK_PARTS.mat.length), fx: Math.floor(rnd() * LOOK_PARTS.fx.length), gun: Math.floor(rnd() * LOOK_PARTS.gun.length),
    c1: pick(LOOK_PALETTES.c1), c2: pick(LOOK_PALETTES.c2), glow: pick(LOOK_PALETTES.glow),
  });
}

// ---------------------------------------------------------------- progression (XP, levels, unlockable looks)
export const XP_PER_KILL = 5, XP_MATCH = 40, XP_WIN = 60, MAX_LEVEL = 30;
/** Level needed for each option of a look part (index = option). Level 1 options are free for everybody, guests included. */
export const LOOK_UNLOCK = {
  helm: [1, 1, 4, 8, 12, 15, 18, 22],
  shoulder: [1, 1, 5, 9, 15, 24],
  back: [1, 1, 3, 7, 11, 16, 27],
  mat: [1, 1, 4, 7, 10, 14, 20, 26],
  fx: [1, 3, 6, 9, 12, 16, 20, 25],
  gun: [1, 2, 4, 6, 8, 11, 14, 17, 20, 24],
};
/** Level for an XP total: 60 xp -> 2, 240 -> 3, 540 -> 4 ... */
export const levelFor = (xp) => Math.min(MAX_LEVEL, 1 + Math.floor(Math.sqrt(Math.max(0, xp || 0) / 60)));
export const xpForLevel = (lv) => (lv <= 1 ? 0 : (lv - 1) * (lv - 1) * 60);
/** Swap any option the player has not unlocked yet for the default one. */
export function clampLook(look, level, who = { level }) {
  const l = sanitizeLook(look); if (!skinOpen(skinFor(l.model, l.skin), who)) l.skin = '';
  for (const k of Object.keys(LOOK_UNLOCK)) if (LOOK_UNLOCK[k][l[k]] > level) l[k] = DEFAULT_LOOK[k];
  return l;
}
/** Names of the options that unlock exactly when reaching `level`. */
export function unlocksAt(level) {
  const out = [];
  for (const k of Object.keys(LOOK_UNLOCK)) LOOK_UNLOCK[k].forEach((req, i) => { if (req === level) out.push(LOOK_PARTS[k][i]); });
  return out;
}

// ---------------------------------------------------------------- daily challenges
// Three challenges per day (same for everybody), reset at midnight US Central (about 05:00 UTC).
export const DAILY_POOL = [
  { id: 'kills', stat: 'kills', text: 'Get {n} kills', goals: [8, 14, 22] },
  { id: 'heads', stat: 'heads', text: 'Land {n} headshots', goals: [3, 6, 10] },
  { id: 'wins', stat: 'wins', text: 'Win {n} match{s} with other players', goals: [1, 2, 3] },
  { id: 'played', stat: 'played', text: 'Finish {n} matches with other players', goals: [2, 3, 5] },
  { id: 'casts', stat: 'casts', text: 'Use skills {n} times', goals: [12, 24, 40] },
  { id: 'damage', stat: 'damage', text: 'Deal {n} damage to players', goals: [1200, 2400, 4000] },
];
export const DAILY_XP = [40, 70, 110]; // reward by difficulty tier
export const DAILY_STATS = DAILY_POOL.map((d) => d.stat);
/** Calendar day key that rolls over at midnight US Central (UTC-5). */
export const dayKey = (now = Date.now()) => new Date(now - 5 * 3600 * 1000).toISOString().slice(0, 10);
export const msUntilDailyReset = (now = Date.now()) => 24 * 3600 * 1000 - ((now - 5 * 3600 * 1000) % (24 * 3600 * 1000));
/** The day's three challenges: one easy, one medium, one hard, each a different type. */
export function dailyFor(key) {
  let h = 2166136261;
  for (const ch of String(key)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const rnd = () => { h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return (h >>> 8) / 16777216; };
  const pool = [...DAILY_POOL];
  const out = [];
  for (let tier = 0; tier < 3; tier++) {
    const d = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    const goal = d.goals[tier];
    out.push({ id: d.id, stat: d.stat, goal, tier, xp: DAILY_XP[tier], text: d.text.replace('{n}', goal).replace('{s}', goal === 1 ? '' : 'es') });
  }
  return out;
}

// ====================================================================== profile: titles, icons, name colours
// Shared by the server (validates what a player may wear) and the client (editor, display).
// req = what unlocks it: { lv } account level, { kills } lifetime kills, { mwins } match wins, { rating } ranked rating.
export const PROF_TITLES = [
  { id: 'rookie', name: 'Rookie', color: '#b8b8b8', req: { lv: 1 } },
  { id: 'marksman', name: 'Marksman', color: '#8fd18f', req: { lv: 5 } },
  { id: 'duelist', name: 'Duelist', color: '#6fc3ff', req: { lv: 10 } },
  { id: 'gladiator', name: 'Gladiator', color: '#ffb04a', req: { lv: 15 } },
  { id: 'champion', name: 'Champion', color: '#c58bff', req: { lv: 20 } },
  { id: 'legend', name: 'Legend', color: '#ffd54a', req: { lv: MAX_LEVEL } },
  { id: 'slayer', name: 'Slayer', color: '#ff7a62', req: { kills: 100 } },
  { id: 'reaper', name: 'Reaper', color: '#ff4d4d', req: { kills: 1000 } },
  { id: 'victor', name: 'Victor', color: '#8fd18f', req: { mwins: 10 } },
  { id: 'warlord', name: 'Warlord', color: '#ff9a3c', req: { mwins: 50 } },
  { id: 'gold', name: 'Gold Contender', color: '#f5c542', req: { rating: 1200 } },
  { id: 'platinum', name: 'Platinum Contender', color: '#6fe0d0', req: { rating: 1400 } },
  { id: 'diamond', name: 'Diamond Contender', color: '#7fb8ff', req: { rating: 1600 } },
  { id: 'olympian', name: 'Olympian', color: '#ffe9a0', req: { rating: 1800 } },
];
export const PROF_ICONS = [
  { id: 'target', ch: '\u{1F3AF}', name: 'Target', req: { lv: 1 } },
  { id: 'sword', ch: '⚔️', name: 'Swords', req: { lv: 3 } },
  { id: 'shield', ch: '\u{1F6E1}️', name: 'Shield', req: { lv: 5 } },
  { id: 'flame', ch: '\u{1F525}', name: 'Flame', req: { lv: 7 } },
  { id: 'snow', ch: '❄️', name: 'Frost', req: { lv: 9 } },
  { id: 'bolt', ch: '⚡', name: 'Bolt', req: { lv: 11 } },
  { id: 'eagle', ch: '\u{1F985}', name: 'Eagle', req: { lv: 13 } },
  { id: 'wolf', ch: '\u{1F43A}', name: 'Wolf', req: { lv: 15 } },
  { id: 'skull', ch: '\u{1F480}', name: 'Skull', req: { lv: 17 } },
  { id: 'dragon', ch: '\u{1F409}', name: 'Dragon', req: { lv: 20 } },
  { id: 'temple', ch: '\u{1F3DB}️', name: 'Temple', req: { lv: 25 } },
  { id: 'crown', ch: '\u{1F451}', name: 'Crown', req: { rating: 1800 } },
];
export const PROF_COLORS = [
  { id: 'white', hex: '#ffffff', name: 'White', req: { lv: 1 } },
  { id: 'green', hex: '#7be07b', name: 'Green', req: { lv: 3 } },
  { id: 'cyan', hex: '#5fd8f0', name: 'Cyan', req: { lv: 6 } },
  { id: 'yellow', hex: '#ffe14d', name: 'Yellow', req: { lv: 9 } },
  { id: 'orange', hex: '#ff9a3c', name: 'Orange', req: { lv: 12 } },
  { id: 'pink', hex: '#ff7ad0', name: 'Pink', req: { lv: 15 } },
  { id: 'purple', hex: '#b58bff', name: 'Purple', req: { lv: 18 } },
  { id: 'red', hex: '#ff5a4a', name: 'Red', req: { lv: 21 } },
  { id: 'gold', hex: '#e2b84a', name: 'Gold', req: { lv: 25 } },
];
/** Special name styles (the extra look of a name on plates, the scoreboard and the menu). Gradients are listed as css stops. */
export const PROF_STYLES = [
  { id: 'glow', name: 'Glow', req: { lv: 4 } },
  { id: 'outline', name: 'Outline', req: { lv: 8 } },
  { id: 'gold', name: 'Gold', req: { lv: 12 }, stops: ['#fff3b0', '#e2b84a', '#a8761a'] },
  { id: 'fire', name: 'Fire', req: { lv: 16 }, stops: ['#fff176', '#ff9a3c', '#e8382a'] },
  { id: 'frost', name: 'Frost', req: { lv: 20 }, stops: ['#ffffff', '#8fdcff', '#4a8fe8'] },
  { id: 'rainbow', name: 'Rainbow', req: { lv: 25 }, stops: ['#ff5a4a', '#ffe14d', '#7be07b', '#5fd8f0', '#b58bff'] },
];
export const OWNER_TITLE = { name: 'OWNER', color: '#ffd54a' };

/** Does an account (stats = { xp, kills, mwins, rating }) meet a requirement? */
export function profMeets(req, s) { return profMeetsBase(req, s); }
function profMeetsBase(req, s) {
  s = s || {};
  if (req.lv) return levelFor(s.xp || 0) >= req.lv;
  if (req.kills) return (s.kills || 0) >= req.kills;
  if (req.mwins) return (s.mwins || 0) >= req.mwins;
  if (req.rating) return (s.rating || 0) >= req.rating;
  return true;
}
export function profReqText(req) {
  if (req.lv) return `Level ${req.lv}`;
  if (req.kills) return `${req.kills} kills`;
  if (req.mwins) return `${req.mwins} match wins`;
  if (req.rating) return `Rating ${req.rating}`;
  return '';
}
const cleanText = (t, n) => String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
export const cleanProfText = cleanText;
export const cleanProfIcon = (t) => Array.from(cleanText(t, 16)).slice(0, 3).join('');

/** Reduce whatever the client sent to the fields we store. */
export function cleanProfPick(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const id = (v) => (typeof v === 'string' && /^[a-z0-9:_-]{1,24}$/i.test(v) ? v : '');
  return { title: id(r.title), icon: id(r.icon), color: id(r.color), ct: cleanText(r.ct, 20), cc: isHex(r.cc) ? r.cc : '', ci: cleanProfIcon(r.ci), cn: isHex(r.cn) ? r.cn : '', ns: id(r.ns) };
}

/**
 * What a player is actually allowed to display: { i: icon text, t: title text, tc: title colour, nc: name colour }.
 * pick = stored choice; s = stats; grants = [{ id, text, icon, color }] the owner awarded; owner = free-form custom allowed.
 * Anything not unlocked silently falls back to nothing, so the server can run this on every join.
 */
export function resolveProf(pick, s, grants = [], owner = false) {
  const p = cleanProfPick(pick);
  const out = { i: '', t: '', tc: '', nc: '', ns: '' };
  const profMeets = (req, st) => owner || profMeetsBase(req, st); // the owner has every title, icon, colour and style open
  if (p.title === 'owner' && owner) { out.t = OWNER_TITLE.name; out.tc = OWNER_TITLE.color; }
  else if (p.title === 'custom' && owner && p.ct) { out.t = p.ct; out.tc = p.cc || OWNER_TITLE.color; }
  else if (p.title.startsWith('g:')) { const g = grants.find((x) => `g:${x.id}` === p.title); if (g) { out.t = cleanText(g.text, 20); out.tc = isHex(g.color) ? g.color : '#ffffff'; } }
  else { const t = PROF_TITLES.find((x) => x.id === p.title); if (t && profMeets(t.req, s)) { out.t = t.name; out.tc = t.color; } }
  if (p.icon === 'custom' && owner && p.ci) out.i = p.ci;
  else if (p.icon.startsWith('g:')) { const g = grants.find((x) => `g:${x.id}` === p.icon); if (g && g.icon) out.i = cleanProfIcon(g.icon); }
  else { const ic = PROF_ICONS.find((x) => x.id === p.icon); if (ic && profMeets(ic.req, s)) out.i = ic.ch; }
  if (p.color === 'custom' && owner && p.cn) out.nc = p.cn;
  else { const c = PROF_COLORS.find((x) => x.id === p.color); if (c && profMeets(c.req, s)) out.nc = c.hex; }
  if (p.ns) { const st = PROF_STYLES.find((x) => x.id === p.ns); if (st && profMeets(st.req, s)) out.ns = st.id; }
  return out;
}


// ---- Game options: global rules the dev panel can change on the fly (the imports above are live bindings, so every module sees the new value)
export const RULES_INFO = [
  { key: 'MOVE_SPEED', label: 'Run speed', group: 'Movement', min: 3, max: 14, step: 0.5, hint: 'Metres per second.' },
  { key: 'CROUCH_SPEED', label: 'Crouch speed', group: 'Movement', min: 0.2, max: 1, step: 0.05, hint: 'Share of run speed while crouched.' },
  { key: 'JUMP_V', label: 'Jump power', group: 'Movement', min: 3, max: 14, step: 0.5, hint: 'Upward speed when jumping.' },
  { key: 'GRAVITY', label: 'Gravity', group: 'Movement', min: 8, max: 50, step: 1, hint: 'Downward pull in metres per second squared.' },
  { key: 'SLOW_FACTOR', label: 'Slow strength', group: 'Movement', min: 0.1, max: 1, step: 0.05, hint: 'Share of speed kept while slowed.' },
  { key: 'FIRE_INTERVAL', label: 'Seconds between shots', group: 'Weapon', min: 0.1, max: 2, step: 0.05, hint: 'Lower is faster.' },
  { key: 'BODY_DMG', label: 'Body damage', group: 'Weapon', min: 1, max: 150, step: 1, hint: 'Per body shot.' },
  { key: 'HEAD_DMG', label: 'Head damage', group: 'Weapon', min: 1, max: 300, step: 1, hint: 'Per headshot.' },
  { key: 'RANGE', label: 'Range', group: 'Weapon', min: 20, max: 300, step: 5, hint: 'How far a shot reaches, in metres.' },
  { key: 'HIT_PAD', label: 'Extra around the body', group: 'Weapon', min: 0, max: 0.6, step: 0.01, hint: 'Shots hit the body as you see it; this makes it thicker all round, in metres.' },
  { key: 'HEAD_PAD', label: 'Extra around the head', group: 'Weapon', min: 0, max: 0.3, step: 0.01, hint: 'The same for the head: how far beside it still counts as a headshot.' },
  { key: 'SHOT_LIMIT', label: 'Shots per round', group: 'Shots', min: 0, max: 60, step: 1, hint: 'Shots at the start of every round or life. 0: no limit.' },
  { key: 'AMMO_KILL', label: 'Shots per kill', group: 'Shots', min: 0, max: 30, step: 1, hint: 'Extra shots for a kill (only with a limit).' },
  { key: 'AMMO_MAX', label: 'Most shots', group: 'Shots', min: 1, max: 99, step: 1, hint: 'Most shots you can hold (only with a limit).' },
  { key: 'MAX_HP', label: 'Max health', group: 'Body', min: 20, max: 500, step: 5, hint: 'Health of every character (applies from the next round or life).' },
  { key: 'PLAYER_R', label: 'Body radius', group: 'Body', min: 0.3, max: 0.7, step: 0.05, hint: 'How wide a player is for walls and gaps, in metres.' },
  { key: 'CROUCH_H', label: 'Crouched height', group: 'Body', min: 0.8, max: 1.7, step: 0.05, hint: 'How tall the hit box is while crouched, in metres.' },
  { key: 'CROUCH_EYE', label: 'Crouched eye height', group: 'Body', min: 0.6, max: 1.5, step: 0.05, hint: 'Where the camera sits while crouched, in metres.' },
  { key: 'HAZARD_DPS', label: 'Lava / fire damage', group: 'Body', min: 1, max: 100, step: 1, hint: 'Damage per second while burning from lava or a fire pool.' },
  { key: 'LOADOUT_BUDGET', label: 'Skill points', group: 'Match', min: 1, max: 12, step: 1, hint: 'How many skill points a loadout may spend.' },
  { key: 'WIN_ROUNDS', label: 'Rounds to win', group: 'Match', min: 1, max: 9, step: 1, hint: 'Team matches: first team to this many rounds wins (custom matches choose their own).' },
  { key: 'ROUND_TIME', label: 'Round time', group: 'Match', min: 20, max: 600, step: 5, hint: 'Seconds per round before the clock decides it.' },
  { key: 'ROUND_START_FREEZE', label: 'Round start freeze', group: 'Match', min: 0.5, max: 15, step: 0.5, hint: 'Seconds everyone waits before a round starts (the first round of a match waits 2 s more).' },
  { key: 'ROUND_END_TIME', label: 'Round end pause', group: 'Match', min: 0.5, max: 15, step: 0.5, hint: 'Seconds between a round ending and the next one.' },
  { key: 'FFA_KILLS', label: 'Free-for-all kill limit', group: 'Match', min: 3, max: 100, step: 1, hint: 'First to this many kills wins.' },
  { key: 'FFA_TIME', label: 'Free-for-all time', group: 'Match', min: 60, max: 1800, step: 10, hint: 'Seconds before the best score wins.' },
  { key: 'RESPAWN_TIME', label: 'Respawn time', group: 'Match', min: 0.5, max: 20, step: 0.5, hint: 'Free-for-all: seconds until you come back.' },
  { key: 'SPAWN_PROTECT', label: 'Spawn protection', group: 'Match', min: 0, max: 6, step: 0.5, hint: 'Free-for-all: seconds you cannot be hurt after respawning.' },
  { key: 'BOT_REACT', label: 'Bot reaction time', group: 'Bots', min: 0, max: 1, step: 0.05, hint: 'Seconds a bot needs to see you before it shoots (even the best aim).' },
  { key: 'BOT_REACT_SLOW', label: 'Bot reaction (worst aim)', group: 'Bots', min: 0, max: 2, step: 0.05, hint: 'Extra reaction seconds for the weakest bots; scales down with aim skill.' },
  { key: 'BOT_NOISE_YAW', label: 'Bot aim wobble (sideways)', group: 'Bots', min: 0, max: 0.5, step: 0.01, hint: 'Radians of miss for the weakest aim.' },
  { key: 'BOT_NOISE_PITCH', label: 'Bot aim wobble (up/down)', group: 'Bots', min: 0, max: 0.5, step: 0.01, hint: 'Radians of miss for the weakest aim.' },
  { key: 'BOT_TURN', label: 'Bot turn speed', group: 'Bots', min: 1, max: 30, step: 0.5, hint: 'How fast bots swing their view (the best aim adds 8 more).' },
  { key: 'BOT_NEAR', label: 'Bot back-off distance', group: 'Bots', min: 1, max: 20, step: 0.5, hint: 'Bots step back when closer than this many metres.' },
  { key: 'BOT_FAR', label: 'Bot approach distance', group: 'Bots', min: 4, max: 40, step: 0.5, hint: 'Bots walk closer when farther than this many metres.' },
];
export const BASE_RULES = {
  MOVE_SPEED, CROUCH_SPEED, JUMP_V, GRAVITY, SLOW_FACTOR, FIRE_INTERVAL, BODY_DMG, HEAD_DMG, RANGE, HIT_PAD, HEAD_PAD, SHOT_LIMIT, AMMO_KILL, AMMO_MAX,
  MAX_HP, PLAYER_R, CROUCH_H, CROUCH_EYE, HAZARD_DPS, LOADOUT_BUDGET, WIN_ROUNDS, ROUND_TIME, ROUND_START_FREEZE, ROUND_END_TIME, FFA_KILLS, FFA_TIME, RESPAWN_TIME, SPAWN_PROTECT,
  BOT_REACT, BOT_REACT_SLOW, BOT_NOISE_YAW, BOT_NOISE_PITCH, BOT_TURN, BOT_NEAR, BOT_FAR,
};
const RULE_SET = {
  MOVE_SPEED: (v) => { MOVE_SPEED = v; for (const m of Object.values(MODELS)) m.speed = v; }, CROUCH_SPEED: (v) => (CROUCH_SPEED = v), JUMP_V: (v) => (JUMP_V = v), GRAVITY: (v) => (GRAVITY = v), SLOW_FACTOR: (v) => (SLOW_FACTOR = v),
  FIRE_INTERVAL: (v) => (FIRE_INTERVAL = v), BODY_DMG: (v) => (BODY_DMG = v), HEAD_DMG: (v) => (HEAD_DMG = v), RANGE: (v) => (RANGE = v),
  HIT_PAD: (v) => (HIT_PAD = v), HEAD_PAD: (v) => (HEAD_PAD = v),
  SHOT_LIMIT: (v) => (SHOT_LIMIT = v), AMMO_KILL: (v) => (AMMO_KILL = v), AMMO_MAX: (v) => (AMMO_MAX = v),
  MAX_HP: (v) => { MAX_HP = v; for (const m of Object.values(MODELS)) m.hp = v; }, PLAYER_R: (v) => (PLAYER_R = v), CROUCH_H: (v) => (CROUCH_H = v), CROUCH_EYE: (v) => (CROUCH_EYE = v), HAZARD_DPS: (v) => (HAZARD_DPS = v),
  LOADOUT_BUDGET: (v) => (LOADOUT_BUDGET = v), WIN_ROUNDS: (v) => (WIN_ROUNDS = v), ROUND_TIME: (v) => (ROUND_TIME = v), ROUND_START_FREEZE: (v) => (ROUND_START_FREEZE = v), ROUND_END_TIME: (v) => (ROUND_END_TIME = v),
  FFA_KILLS: (v) => (FFA_KILLS = v), FFA_TIME: (v) => (FFA_TIME = v), RESPAWN_TIME: (v) => (RESPAWN_TIME = v), SPAWN_PROTECT: (v) => (SPAWN_PROTECT = v),
  BOT_REACT: (v) => (BOT_REACT = v), BOT_REACT_SLOW: (v) => (BOT_REACT_SLOW = v), BOT_NOISE_YAW: (v) => (BOT_NOISE_YAW = v), BOT_NOISE_PITCH: (v) => (BOT_NOISE_PITCH = v),
  BOT_TURN: (v) => (BOT_TURN = v), BOT_NEAR: (v) => (BOT_NEAR = v), BOT_FAR: (v) => (BOT_FAR = v),
};
/** Put every rule back to the built-in value, then apply the valid entries of `raw`. Returns the changed ones. */
export function applyRules(raw) {
  const out = {};
  for (const i of RULES_INFO) {
    RULE_SET[i.key](BASE_RULES[i.key]);
    const v = raw && typeof raw === 'object' ? Number(raw[i.key]) : NaN;
    if (Number.isFinite(v) && v >= i.min && v <= i.max && v !== BASE_RULES[i.key]) { RULE_SET[i.key](v); out[i.key] = v; }
  }
  return out;
}

// ---- Per-skill numbers (every number inside a skill's effect). Data, not code: the dev panel edits them, the owner saves them for everyone.
// FROZEN JSON SHAPE (the dev panel builds its UI from this):
//   GET /api/tuning -> { spellFields: [ { spell, key, label, group, unit, base, min, max, step, hint } ], nums: { dash: { dist: 9 } }, ... }
//   spell : id in SPELLS ('dash', 'shield', ...)           key   : field id, unique inside the spell ('dist', 'time', ...)
//   label : short name shown in the panel                  group : 'Movement' | 'Damage' | 'Timing' | 'Area' | 'Effects'
//   unit  : 'm' | 's' | '%' | 'x' | 'hp' | '' (also 'm/s' for speeds)  base : built-in value   min/max/step : allowed range and slider step   hint : one-line help
//   nums  : ONLY the changed values, { spellId: { key: number } }. POST /api/admin/tuning { tune, nums } sets the whole list (anything missing goes back to base).
// Code reads a live value with num(spell, key); applySpellFields(nums) resets everything to base, then applies the valid entries and returns the changed ones.
const F = (spell, key, label, group, unit, base, min, max, step, hint) => ({ spell, key, label, group, unit, base, min, max, step, hint });
export const SPELL_FIELDS = [
  F('dash', 'dist', 'Dash distance', 'Movement', 'm', 6, 1, 25, 0.5, 'How far the burst carries you (distance = speed x time).'),
  F('dash', 'time', 'Dash duration', 'Timing', 's', 0.2, 0.05, 1, 0.05, 'How long the burst lasts. Longer with the same distance is slower.'),
  F('shield', 'reduce', 'Damage reduction', 'Effects', '%', 40, 5, 100, 5, 'Share of incoming damage that is blocked.'),
  F('shield', 'time', 'Shield duration', 'Timing', 's', 2.5, 0.5, 15, 0.5, 'How long the shield holds.'),
  F('heal', 'amount', 'Heal amount', 'Effects', 'hp', 50, 5, 300, 5, 'Health restored instantly (capped at max health).'),
  F('shockwave', 'range', 'Shockwave range', 'Area', 'm', 30, 5, 100, 1, 'How far the aimed shot reaches.'),
  F('shockwave', 'radius', 'Shockwave hit width', 'Area', 'm', 0.9, 0.3, 3, 0.1, 'How wide the aimed shot is (bigger is easier to land).'),
  F('shockwave', 'push', 'Shockwave push speed', 'Movement', 'm/s', 24, 4, 60, 1, 'Speed the target is thrown at.'),
  F('shockwave', 'time', 'Shockwave push time', 'Timing', 's', 0.3, 0.1, 1.5, 0.05, 'How long the push lasts (distance = speed x time).'),
  F('pushback', 'radius', 'Pushback radius', 'Area', 'm', 7, 2, 25, 0.5, 'Enemies inside this distance are shoved.'),
  F('pushback', 'push', 'Pushback speed', 'Movement', 'm/s', 26, 4, 60, 1, 'Speed enemies are thrown at.'),
  F('pushback', 'time', 'Pushback time', 'Timing', 's', 0.3, 0.1, 1.5, 0.05, 'How long the shove lasts (distance = speed x time).'),
  F('bind', 'time', 'Root duration', 'Effects', 's', 1.8, 0.3, 8, 0.1, 'How long the target cannot move.'),
  F('bind', 'window', 'Time to use it', 'Timing', 's', 6, 1, 30, 0.5, 'You must land the shot within this time.'),
  F('firepool', 'range', 'Fire Pool range', 'Area', 'm', 30, 5, 100, 1, 'How far the aimed shot reaches.'),
  F('firepool', 'radius', 'Fire Pool radius', 'Area', 'm', 3, 0.5, 12, 0.5, 'Size of the burning patch.'),
  F('firepool', 'time', 'Fire Pool duration', 'Timing', 's', 5, 1, 30, 0.5, 'How long the ground burns.'),
  F('firepool', 'dps', 'Fire damage per second', 'Damage', 'hp', 14, 1, 100, 1, 'Damage per second while burning.'),
  F('firepool', 'linger', 'Burn after leaving', 'Timing', 's', 1.2, 0, 8, 0.1, 'How long the burn lasts after stepping out.'),
  F('nova', 'radius', 'Nova radius', 'Area', 'm', 5, 1, 20, 0.5, 'Enemies inside this distance are hit.'),
  F('nova', 'damage', 'Nova damage', 'Damage', 'hp', 12, 0, 150, 1, 'Instant damage to each enemy.'),
  F('nova', 'slow', 'Nova slow time', 'Effects', 's', 3, 0.5, 12, 0.5, 'How long enemies are slowed.'),
  F('barbed', 'window', 'Buff duration', 'Timing', 's', 6, 1, 30, 0.5, 'How long your hits cause bleeding.'),
  F('barbed', 'time', 'Bleed duration', 'Timing', 's', 4, 0.5, 15, 0.5, 'How long a hit target bleeds.'),
  F('barbed', 'dps', 'Bleed damage per second', 'Damage', 'hp', 6, 0, 60, 1, 'Damage per second while bleeding (standing still).'),
  F('barbed', 'moving', 'Bleed while moving', 'Damage', 'x', 1.8, 1, 5, 0.1, 'Bleed damage multiplier when the target is moving.'),
  F('blink', 'dist', 'Blink distance', 'Movement', 'm', 9, 2, 30, 0.5, 'How far you teleport (stops at walls).'),
  F('grapple', 'range', 'Grapple range', 'Area', 'm', 28, 5, 80, 1, 'Farthest wall you can hook.'),
  F('grapple', 'speed', 'Grapple pull speed', 'Movement', 'm/s', 30, 8, 70, 1, 'How fast you are pulled.'),
  F('smoke', 'range', 'Smoke range', 'Area', 'm', 24, 5, 80, 1, 'How far the aimed shot reaches.'),
  F('smoke', 'radius', 'Smoke radius', 'Area', 'm', 3.6, 1, 12, 0.2, 'Size of the cloud.'),
  F('smoke', 'time', 'Smoke duration', 'Timing', 's', 7, 1, 30, 0.5, 'How long the cloud blocks sight.'),
  F('decoy', 'time', 'Decoy duration', 'Timing', 's', 6, 1, 30, 0.5, 'How long the fake copy lasts.'),
  F('decoy', 'speed', 'Decoy walk speed', 'Movement', 'm/s', 5, 0, 14, 0.5, 'How fast the decoy walks.'),
  F('decoy', 'range', 'Decoy range', 'Area', 'm', 40, 5, 100, 1, 'How far the aimed shot reaches.'),
  F('slowtrap', 'range', 'Trap range', 'Area', 'm', 40, 5, 100, 1, 'How far the aimed shot reaches.'),
  F('slowtrap', 'radius', 'Trap trigger radius', 'Area', 'm', 1.5, 0.5, 6, 0.1, 'How close an enemy must step.'),
  F('slowtrap', 'time', 'Trap lifetime', 'Timing', 's', 45, 5, 180, 5, 'How long an untouched mine stays.'),
  F('slowtrap', 'arm', 'Arming time', 'Timing', 's', 0.8, 0, 5, 0.1, 'Delay before a planted mine can trigger.'),
  F('slowtrap', 'slow', 'Trap slow time', 'Effects', 's', 3, 0.5, 12, 0.5, 'How long the victim is slowed.'),
  F('slowtrap', 'max', 'Max mines', 'Effects', '', 2, 1, 8, 1, 'Mines you can have out at once (the oldest goes first).'),
  F('mark', 'range', 'Mark range', 'Area', 'm', 60, 5, 150, 5, 'How far the aimed shot reaches.'),
  F('mark', 'radius', 'Mark hit width', 'Area', 'm', 1.3, 0.3, 4, 0.1, 'How wide the aimed shot is.'),
  F('mark', 'time', 'Mark duration', 'Timing', 's', 5, 1, 30, 0.5, 'How long your team sees the target through walls.'),
  F('gravity', 'range', 'Gravity Well range', 'Area', 'm', 26, 5, 80, 1, 'How far the aimed shot reaches.'),
  F('gravity', 'radius', 'Gravity Well radius', 'Area', 'm', 4.5, 1, 15, 0.5, 'Everything inside is pulled in.'),
  F('gravity', 'time', 'Gravity Well duration', 'Timing', 's', 2.5, 0.5, 15, 0.5, 'How long the field lasts.'),
  F('gravity', 'pull', 'Gravity Well pull', 'Movement', 'm/s', 4.5, 0.5, 20, 0.5, 'Pull speed toward the centre (allies feel half).'),
  F('polymorph', 'range', 'Polymorph range', 'Area', 'm', 40, 5, 100, 1, 'How far the aimed shot reaches.'),
  F('polymorph', 'radius', 'Polymorph hit width', 'Area', 'm', 0.9, 0.3, 3, 0.1, 'How wide the aimed shot is.'),
  F('polymorph', 'time', 'Sheep duration', 'Effects', 's', 2, 0.5, 10, 0.5, 'How long the target cannot shoot or use skills.'),
  F('overcharge', 'mult', 'Damage multiplier', 'Damage', 'x', 2, 1, 5, 0.1, 'Your next shot deals this times its damage.'),
  F('overcharge', 'window', 'Time to use it', 'Timing', 's', 6, 1, 30, 0.5, 'You must fire within this time.'),
];
const NUMS = {};
const UNITS = Object.fromEntries(SPELL_FIELDS.map((f) => [f.spell + '.' + f.key, f.unit]));
for (const f of SPELL_FIELDS) (NUMS[f.spell] || (NUMS[f.spell] = {}))[f.key] = f.base;
/** The live value of one skill number (what the dev panel last applied, or the built-in one). Every skill effect reads its numbers through this. */
export const num = (spell, key) => NUMS[spell][key];
/** Reset every skill number to its built-in value, then apply the valid entries of `raw` ({ spell: { key: number } }). Returns only the changed ones. */
export function applySpellFields(raw) {
  const out = {};
  for (const f of SPELL_FIELDS) {
    NUMS[f.spell][f.key] = f.base;
    const o = raw && typeof raw === 'object' ? raw[f.spell] : null;
    const v = o && typeof o === 'object' ? Number(o[f.key]) : NaN;
    if (Number.isFinite(v) && v >= f.min && v <= f.max && v !== f.base) { NUMS[f.spell][f.key] = v; (out[f.spell] || (out[f.spell] = {}))[f.key] = v; }
  }
  return out;
}
export const applyNums = applySpellFields;

// ---- Descriptions with live numbers. A desc may hold {key} (the live number, e.g. 'Take {reduce}% less damage for {time}s.') or {key:u} (number plus its unit).
const fmtNum = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));
/** Resolve the {key} / {key:u} placeholders of `text` against skill `id`'s live numbers. Unknown placeholders stay as written. */
export function resolveDesc(id, text) {
  return String(text ?? '').replace(/\{(\w+)(?::(\w+))?\}/g, (m, key, f) => {
    const v = NUMS[id] && NUMS[id][key];
    if (typeof v !== 'number') return m;
    return fmtNum(v) + (f === 'u' ? UNITS[id + '.' + key] || '' : '');
  });
}
/** The skill's description as players read it (placeholders filled with the live numbers; works for dev-edited text too). */
export const fillDesc = (id) => (SPELLS[id] ? resolveDesc(id, SPELLS[id].desc) : '');
/** The raw description with its placeholders, as stored and edited in the dev panel. */
export const describeRaw = (id) => (SPELLS[id] ? SPELLS[id].desc : '');
/** Small facts line for tooltips: cooldown, cost, and the range if the skill has one. */
export function skillNumbers(id) {
  const sp = SPELLS[id]; if (!sp) return '';
  const r = NUMS[id] && NUMS[id].range;
  return `Ready again after ${fmtNum(sp.cd)}s${typeof r === 'number' ? `, reaches ${fmtNum(r)}m` : ''}`;
}
