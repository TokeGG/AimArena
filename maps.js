// Arena maps: pure data (sim.js imports this module; the Dust2 piece list sits in mapdata-dust2.js).
// The team maps are point-symmetric: each wall/hazard at (x,z) has a twin at (-x,-z). The free-for-all Dust 2 map is not.
// size: arena half-extent (arena spans -size..size on x and z). ffa: true = deathmatch-only map.
// Team maps list 3 team-0 spawns {x,z,yaw}; team 1 is derived by the sim as (-x,-z,yaw+PI).
// FFA maps list ffaSpawns {x,z}. Yaw 0 faces -z (look dir = (-sin yaw, -cos yaw)).
import { DUST2_SIZE, DUST2_SPAWNS, DUST2_PIECES } from './mapdata-dust2.js';
import { cleanGate, GATE_MIN_H } from './gate.js';
import { MORE_MAPS } from './maps-more.js';
import { FFA_BIG_MAPS } from './maps-ffa.js';
import { spreadSpawns } from './ffaspawn.js';
import { FLECHE_MAPS, FLECHE_RANGE } from './maps-fleche.js';

const SHIELD_H = 3.5;

const box = (cx, cz, w, d, h, kind, opt) => ({
  minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, h, kind, ...opt,
});

// Raised pieces (same wall format the dev panel's editor writes): a deck is a walkway (players walk under it and stand on it),
// a ramp slopes from the ground up to the deck height. The twin of a ramp rises the other way.
const DECK_Y0 = 2.2, DECK_H = 2.5; // ramps need >= 5.5 m of run (bots climb at most 0.5 m per metre)
const deck = (x, z, w, d) => [x, z, w, d, DECK_H, 'walkway', { y0: DECK_Y0 }];
// a ramp's top is one step (0.45) above the deck so a player walking up it is already above the deck edge when he reaches it.
// Keep a ramp's high edge flush with the deck edge on a whole-metre line (bots navigate on a 1 m grid).
const RAMP_H = DECK_H + 0.45;
const ramp = (x, z, w, d, dir) => [x, z, w, d, RAMP_H, 'ramp', { ramp: dir, y0: 0 }];
const FLIP = { px: 'nx', nx: 'px', pz: 'nz', nz: 'pz' };

// centre: self-symmetric pieces [x,z,w,d,h,kind] at (0,0) only; half: pairs [x,z,w,d,h,kind?,opt?] (twin is added)
function build(centre, half) {
  const walls = [];
  for (const [x, z, w, d, h, kind, opt] of centre) walls.push(box(x, z, w, d, h, kind || (h < 2 ? 'low' : 'cover'), opt));
  for (const [x, z, w, d, h, kind, opt] of half) {
    const k = kind || (h < 2 ? 'low' : 'cover');
    walls.push(box(x, z, w, d, h, k, opt));
    walls.push(box(-x, -z, w, d, h, k, opt && opt.ramp ? { ...opt, ramp: FLIP[opt.ramp] } : opt));
  }
  return walls;
}

const mirrorHaz = (list) => {
  const out = [];
  for (const [x, z, r] of list) {
    out.push({ x, z, r });
    if (x !== 0 || z !== 0) out.push({ x: -x, z: -z, r });
  }
  return out;
};

// Theme colours of a map (see world.js): sky gradient, stone, trim, lights. The textures come from the map's `style`
// (kit.js) and may be tinted with `colors` ({ stone, sand, floor }: they multiply the style's textures).
const THEME = (o) => ({
  stars: false, fog: [70, 230], sunDir: [-0.5, 0.42, -0.76], floorLine: 'rgba(20,12,4,.55)', floorTint: 'rgba(255,230,190,.06)', torch: 0xffa850, ...o,
});

// ---------------------------------------------------------------- Hub Plaza (size 30): medium, a raised hub in the middle
// Team maps are three different places on purpose. Hub Plaza is the balanced middle size: two bases, four open lanes and a
// raised hub in the middle that both teams fight for (a platform with a ramp on each side and a block to climb on top).
const hubplaza = {
  id: 'hubplaza',
  name: 'Hub Plaza',
  tagline: 'Medium plaza: fight for the raised hub in the middle',
  size: 30,
  ffa: false,
  spawns: [
    { x: -3, z: -26, yaw: Math.PI },
    { x: 3, z: -26, yaw: Math.PI },
    { x: 0, z: -24.5, yaw: Math.PI },
  ],
  walls: build([
    deck(0, 0, 10, 10), // the hub
    [0, 0, 3, 3, 3], // a block on the hub: take cover behind it or jump up on top
  ], [
    // protective base pocket (shield wall in front, two back walls)
    [0, -19.5, 20, 1.2, SHIELD_H, 'shield'],
    [-10.6, -26.75, 1.2, 6.5, SHIELD_H, 'shield'],
    [10.6, -26.75, 1.2, 6.5, SHIELD_H, 'shield'],
    // ramps up onto the hub (the twin climbs the other two sides)
    ramp(-8.25, 0, 6.5, 3, 'px'),
    ramp(0, -8.25, 3, 6.5, 'pz'),
    // cover in the four corners of the plaza
    [9, 9, 3, 3, 3],
    [-9, 9, 3, 3, 3],
    // first cover outside each base gate
    [-14, -14, 4, 1.2, 1.0],
    [0, -14.5, 6, 1.2, 1.0],
    // walls that split the side lanes
    [-18, -6, 1.5, 6, 3],
    [18, -10, 1.5, 6, 3],
    // an overlook on each flank
    deck(-24, 2, 6, 8),
    ramp(-24, -5.25, 3, 6.5, 'pz'),
  ]),
  hazards: [],
  style: 'dust',
  theme: THEME({
    haze: 0x3a2418, fog: [80, 250], sunDir: [-0.7, 0.34, -0.6],
    sky: [[0, '#1a1230'], [0.3, '#4a2a50'], [0.46, '#c4623a'], [0.5, '#f2a65a'], [0.56, '#7a3a28'], [1, '#2a1a14']],
    marble: 0xb09a72, marbleDark: 0x6b5a3a, sand: 0xb8884a, sandDark: 0x8a6232, gold: 0xe0b060,
    floor: '#8a6a40', hemi: [0xf0b070, 0x3a2410, 1.05], moon: [0xffc890, 1.3], moonDisc: 0xffe0b0, moonHalo: 0xff8a40,
    ground: 0x30200e, mountain: 0x4a2a14, cloud: 0xa05a2a, accent: 0xe0b060,
  }),
};

// ---------------------------------------------------------------- Cellblock (size 22): small, tight corridors
// The close-quarters map: a ring of narrow corridors around a walled room, doors everywhere, no long sight lines.
const cellblock = {
  id: 'cellblock',
  name: 'Cellblock',
  tagline: 'Small and tight: narrow corridors, doors and corners',
  size: 22,
  ffa: false,
  spawns: [
    { x: -3, z: -20.5, yaw: Math.PI },
    { x: 3, z: -20.5, yaw: Math.PI },
    { x: 0, z: -19.2, yaw: Math.PI },
  ],
  walls: build([
    [0, 0, 2, 2, 3], // a pillar in the middle of the central room
  ], [
    // base pocket (the exits lead out sideways into the outer lane)
    [0, -16.8, 15.2, 1.2, SHIELD_H, 'shield'],
    [-7.6, -21, 1.2, 2, SHIELD_H, 'shield'],
    [7.6, -21, 1.2, 2, SHIELD_H, 'shield'],
    // the outer wall between the two lanes, with a door on each side of the base
    [-13.8, -16.8, 7.2, 1.2, 3],
    [14.7, -16.8, 5.4, 1.2, 3],
    [-16.8, -8.1, 1.2, 16.2, 3],
    [-16.8, 9.6, 1.2, 13.2, 3],
    // the central room: one door on every side, each pair offset so nobody looks straight through
    [-2.8, -5.6, 5.6, 1.2, 3],
    [4, -5.6, 3.2, 1.2, 3],
    [-5.6, -4, 1.2, 3.2, 3],
    [-5.6, 2.8, 1.2, 5.6, 3],
    // the ring corridor's outer wall, with its own doors
    [-3, -11, 17.2, 1.2, 3],
    [9.8, -11, 3.6, 1.2, 3],
    [-11, -9.8, 1.2, 3.6, 3],
    [-11, 3, 1.2, 17.2, 3],
    // crates to duck behind in the long lanes
    [-21.2, -4, 1.6, 3, 1.0],
    [-15.2, -6, 2, 3, 1.0],
    [21, 6, 2, 1.6, 1.0],
  ]),
  hazards: [],
  style: 'duststeel',
  theme: THEME({
    haze: 0x16282a, fog: [45, 150], sunDir: [-0.3, 0.6, -0.5],
    sky: [[0, '#04090c'], [0.3, '#0a1a20'], [0.46, '#16404a'], [0.5, '#3a7a80'], [0.56, '#12353c'], [1, '#0c1618']],
    marble: 0x7a9098, marbleDark: 0x445a60, sand: 0x6a7a70, sandDark: 0x3c4a44, gold: 0xe0a040,
    floor: '#3a4a48', floorTint: 'rgba(120,220,210,.06)', hemi: [0x78c0c0, 0x1a2a2c, 0.95], moon: [0xb8f0f0, 1.1], moonDisc: 0xe0fcfc, moonHalo: 0x50c8c0,
    torch: 0xffb040, ground: 0x0e1c1e, mountain: 0x14282c, cloud: 0x3a6a70, accent: 0xe0a040,
  }),
  colors: { stone: '#d4e4dc', floor: '#b8c4c0' },
};

// ---------------------------------------------------------------- Highline (size 42): large, open and vertical
const highline = {
  id: 'highline',
  name: 'Highline',
  tagline: 'Large and open: high catwalks, long ramps, long sight lines',
  size: 42,
  ffa: false,
  spawns: [
    { x: -38, z: -3, yaw: -Math.PI / 2 },
    { x: -38, z: 3, yaw: -Math.PI / 2 },
    { x: -40, z: 0, yaw: -Math.PI / 2 },
  ],
  walls: build([
    deck(0, 0, 16, 6), // a bridge over the middle
  ], [
    // base pocket (open to the north and south)
    [-34, 0, 1.2, 12, SHIELD_H, 'shield'],
    [-37, -9, 6, 1.2, 3],
    [-37, 9, 6, 1.2, 3],
    // ramps up onto the bridge
    ramp(-11.25, 0, 6.5, 3, 'px'),
    // catwalks along the north and south edges, reached by a long ramp from the base side
    deck(-8, -35, 22, 4),
    ramp(-22.25, -35, 6.5, 3, 'px'),
    // lookout towers on the ground floor of each half
    deck(-16, -18, 8, 8),
    ramp(-16, -25.25, 3, 6.5, 'pz'),
    // big ground cover: blocks, walls and low walls so no lane stays open end to end
    [-26, 8, 4, 4, 3],
    [-26, 22, 1.6, 8, 3],
    [-5, 12, 1.6, 6, 3],
    [10, -8, 4, 4, 3],
    [8, -22, 1.6, 6, 3],
    [20, -26, 1.6, 6, 3],
    [-24, -6, 1.6, 6, 3],
    [-6, -9, 6, 1.6, 1.0],
    [-18, 4, 6, 1.6, 1.0],
    [16, 8, 6, 1.6, 1.0],
    [-12, 28, 8, 1.6, 1.0],
    [-30, 30, 5, 1.6, 3],
    [-1, 22, 6, 1.6, 3],
  ]),
  hazards: [],
  style: 'dustcobble',
  theme: THEME({
    haze: 0x1c2a48, fog: [100, 280], sunDir: [-0.4, 0.55, -0.8],
    sky: [[0, '#02040c'], [0.3, '#081030'], [0.46, '#1a3a70'], [0.5, '#5a8ac0'], [0.56, '#17305a'], [1, '#10182a']],
    stars: true,
    marble: 0x8aa0c0, marbleDark: 0x4a5c7a, sand: 0x6a7a96, sandDark: 0x3e4a62, gold: 0x9fd0ff,
    floor: '#3e4e68', floorTint: 'rgba(180,210,255,.07)', hemi: [0x8ab0ff, 0x1c2840, 1.0], moon: [0xc8dcff, 1.3], moonDisc: 0xf0f6ff, moonHalo: 0x7fa8ff,
    torch: 0x8fd0ff, fire: 0x8fd0ff, ground: 0x10182a, mountain: 0x1a2640, cloud: 0x44608a, accent: 0x9fd0ff,
  }),
  colors: { stone: '#aac4ff', sand: '#b8c8e8', floor: '#9fb0d8' },
};

// ---------------------------------------------------------------- Dust 2 (size 76, free-for-all)
// The real Dust2 (scripts/dust2-build.mjs): what you see is the model of the map, what you collide with is derived from it on a 0.25 m grid as
// the editor's pieces: floors are flat and sloped ramps (stairs become the slope through their treads), buildings and crates are solid boxes,
// windows leave a gap, ceilings and lintels are walkways nobody walks on. Edit the pieces in the map editor like any other map.
const KIND_OF = ['cover', 'low', 'ramp', 'walkway', 'walkway'], RAMP_OF = ['px', 'nx', 'pz', 'nz']; // kind 4 is a ceiling: a walkway that nothing walks on
const unpackPieces = (text) => text.split('\n').map((line) => {
  const [minX, maxX, minZ, maxZ, h, k, r, y0] = line.split(',').map(Number);
  const kind = KIND_OF[k];
  return { minX, maxX, minZ, maxZ, h, kind, ...(kind === 'ramp' ? { ramp: RAMP_OF[r], y0 } : kind === 'walkway' ? { y0, ...(k === 4 ? { roof: true } : {}) } : {}) };
});
const dust2 = {
  id: 'dust2',
  name: 'Dust 2',
  tagline: 'The real Dust2 as a big free-for-all arena',
  size: DUST2_SIZE,
  ffa: true,
  ffaSpawns: DUST2_SPAWNS,
  walls: unpackPieces(DUST2_PIECES),
  hazards: [],
  style: 'dust',
  // the arena you see is the real Dust2 model (arenamodel.js); `walls` are only what the game collides with (the map editor can hide the model to show them)
  visual: { model: '/models/arenas/dust2.glb?v=2', rev: 2 }, // rev: saved edits and custom copies of the older, blocky Dust 2 (rev missing) do not get the model
  theme: THEME({
    haze: 0xb89c70, fog: [90, 260], sunDir: [-0.45, 0.62, -0.6],
    sky: [[0, '#3a6aa8'], [0.3, '#6aa0d8'], [0.46, '#b8d4ee'], [0.5, '#f4e6c0'], [0.56, '#c8a672'], [1, '#9a8260']],
    marble: 0xc8a878, marbleDark: 0x8a6a48, sand: 0xc09050, sandDark: 0x8a6232, gold: 0xe8c070,
    floor: '#a08050', floorTint: 'rgba(255,225,170,.05)', hemi: [0xfff0d0, 0x6a5030, 0.95], moon: [0xfff0d8, 1.5], moonDisc: 0xfffbe8, moonHalo: 0xffe0a0,
    torch: 0xffb060, ground: 0x6a5030, mountain: 0x8a6a48, cloud: 0xf0e0c0, accent: 0xe8c070,
  }),
};

// ---------------------------------------------------------------- range (size 22, solo practice)
// A small open yard with a few cover pieces; the dummies live here. Not offered in the normal menus.
const range = {
  id: 'range',
  name: 'Practice Range',
  tagline: 'Solo target practice with moving dummies',
  size: 22,
  ffa: true,
  range: true,
  ffaSpawns: [[-16, -14], [0, -18], [16, -14]].flatMap(([x, z]) => [{ x, z }, { x: -x, z: -z }]),
  walls: build([], [
    [11, -10, 4, 1.2, 3], [-6, -12, 1.2, 4, 3], [14, 10, 3, 3, 1.0], [4, -4, 3, 1.2, 1.0], [-14, 4, 1.2, 6, 3],
  ]),
  hazards: [],
  style: 'dust',
  theme: { ...hubplaza.theme },
};

const { frozenlake, overgrown, ...MORE_TEAM_MAPS } = MORE_MAPS; // (Dust 2 stays the first free-for-all map)
export const MAPS = { ...FLECHE_MAPS, hubplaza, cellblock, highline, ...MORE_TEAM_MAPS, dust2, frozenlake, overgrown, ...FFA_BIG_MAPS, range: { ...range, ...FLECHE_RANGE } };
/** Fleche offers only its own arenas. The older ones are still known (old replays, custom maps made from them), just not on any list. */
const offered = (id) => !!MAPS[id].visual?.pbr || !!MAPS[id].custom;
export const MAP_IDS = Object.keys(MAPS);
export const DEFAULT_MAP = 'colosseum';
/** The maps this game had before 0.27: saved custom maps, replays and old settings that still name them are moved to the closest new map. */
export const LEGACY_MAPS = { olympus: 'hubplaza', agora: 'hubplaza', foundry: 'cellblock', frostpeak: 'highline', dunes: 'highline', necropolis: 'dust2', ashpit: 'dust2' };
/** What the retired maps were called (match history and old replays still name them). */
export const LEGACY_NAMES = { olympus: 'Temple of Zeus', foundry: "Hades' Foundry", frostpeak: 'Frostpeak Ruins', colosseum: 'Gladiator Colosseum', agora: 'Agora Market', dunes: 'Ember Dunes', necropolis: 'Necropolis', ashpit: 'Ashpit' };
export const mapIdOf = (id) => (MAPS[id] ? id : LEGACY_MAPS[id] || DEFAULT_MAP);
export const TEAM_MAP_IDS = MAP_IDS.filter((id) => !MAPS[id].ffa && offered(id));
export const FFA_MAP_IDS = MAP_IDS.filter((id) => MAPS[id].ffa && !MAPS[id].range && offered(id));

// ---------------------------------------------------------------- custom maps (made in the dev panel, registered at runtime)
// A custom map is a copy of a built-in map's look and spawns with its own walls. Both server and browser call this with the
// saved definition, so the sim and the renderer see the same map. Deleted maps leave the pick lists but stay known, so a match
// still running on one finishes.
export const MAX_CUSTOM_MAPS = 24;
export function registerCustomMap(def) {
  if (!def || typeof def.id !== 'string' || !/^c_[a-z0-9]{4,10}$/.test(def.id)) return false;
  const base = MAPS[LEGACY_MAPS[def.from] || def.from];
  const preview = /^c_prevw\d$/.test(def.id); // the editor's hidden preview ids may stand in for the practice range too (to draw / audit it)
  if (!base || base.custom || (base.range && !preview)) return false;
  const copy = (o) => JSON.parse(JSON.stringify(o));
  const from = MAPS[def.from] ? def.from : LEGACY_MAPS[def.from];
  const map = { ...copy({ ...base, theme: undefined, walls: undefined, colors: base.colors }), theme: { ...base.theme }, id: def.id, name: String(def.name || 'Custom map').slice(0, 28), tagline: typeof def.description === 'string' && def.description.trim() ? def.description.trim().slice(0, 80) : 'Custom map', custom: true, from, walls: copy(def.walls) };
  const look = cleanLook(def); // optional own style and colours; old maps without them keep the look of `from`
  if (look.style) map.style = look.style;
  if (look.colors) { map.colors = look.colors; for (const [k, v] of Object.entries(look.colors)) if (!['stone', 'sand', 'floor'].includes(k)) map.theme[k] = parseInt(v.slice(1), 16); } // stone / sand / floor only tint textures (map.colors)
  if (look.visual === false || (base.visual && def.rev !== base.visual.rev)) delete map.visual; // (a copy made on an older layout keeps its own pieces)
  if (look.env) { map.env = look.env; map.theme = applyEnv(map.theme, look.env); }
  if (look.hidden) map.hidden = true;
  if (look.fire) { if (look.fire.i !== undefined) map.theme.fireI = look.fire.i; if (look.fire.color) map.theme.fire = parseInt(look.fire.color.slice(1), 16); }
  if (look.decor) map.decor = look.decor;
  if (look.textures) map.textures = look.textures;
  if (Array.isArray(def.spawns) && def.spawns.length && !base.ffa) map.spawns = copy(def.spawns);
  if (Array.isArray(def.ffaSpawns) && def.ffaSpawns.length && base.ffa) map.ffaSpawns = copy(def.ffaSpawns);
  if (def.imp === true) applyImported(map, def, look);
  if (map.ffa && !map.range && map.ffaSpawns) map.ffaSpawns = spreadSpawns(map.ffaSpawns); // spawns closer than 12 m to an earlier one are dropped
  if (!preview) delete map.range;
  const known = !!MAPS[def.id];
  MAPS[def.id] = map;
  if (!known) MAP_IDS.push(def.id);
  UNLISTED.delete(def.id);
  if (look.hidden) UNLISTED.add(def.id); // a draft: not in the pick lists until it is published
  relist();
  return true;
}
/** Maps made from an uploaded 3D model (the map importer): own size, own kind, own arena model, credit. */
export const MODEL_URL = /^\/uploads\/map\/m[0-9a-f]{10}\.glb$/;
export const PREVIEW_MODEL_URL = '/uploads/map/mpreview00.glb'; // (the editor's preview of a model that is not uploaded yet; arenamodel.js preloads it)
function applyImported(map, def, look) {
  const sz = Math.round(Number(def.size));
  if (sz >= 16 && sz <= 100) map.size = sz;
  map.imp = true; map.ffa = def.ffa === true;
  if (typeof def.credit === 'string' && def.credit.trim()) map.credit = def.credit.trim().slice(0, 300);
  delete map.visual;
  if (look.visual !== false && (MODEL_URL.test(def.model) || def.model === PREVIEW_MODEL_URL)) map.visual = { model: def.model, rev: Number(def.mrev) || 1, ...(typeof def.cap === 'string' && /^#[0-9a-fA-F]{6}$/.test(def.cap) ? { cap: def.cap } : {}) };
  const copy = (o) => JSON.parse(JSON.stringify(o));
  if (map.ffa) { delete map.spawns; delete map.spawns2; map.ffaSpawns = Array.isArray(def.ffaSpawns) && def.ffaSpawns.length ? copy(def.ffaSpawns) : [{ x: 0, z: 0 }]; }
  else {
    delete map.ffaSpawns;
    map.spawns = Array.isArray(def.spawns) && def.spawns.length ? copy(def.spawns) : [{ x: 0, z: 0, yaw: 0 }];
    if (Array.isArray(def.spawns2) && def.spawns2.length) map.spawns2 = copy(def.spawns2); else delete map.spawns2;
  }
}
// ---- which maps are on offer. UNLISTED: deleted custom maps, drafts and editor previews. MAP_OFF: the owner's switches per map
// { mapId: { m2, m3, ffa, ranked, quick } } where `false` means off (a missing key is on). A map off in every mode of its kind leaves the pick lists.
const UNLISTED = new Set();
export let MAP_OFF = {};
const MODE_KEYS = ['m2', 'm3', 'ffa', 'ranked', 'quick'];
export function cleanMapOff(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, o] of Object.entries(raw)) {
    if (!MAPS[id] || MAPS[id].range || !o || typeof o !== 'object') continue;
    const c = {}; for (const k of MODE_KEYS) if (o[k] === false) c[k] = false;
    if (Object.keys(c).length) out[id] = c;
  }
  return out;
}
/** Is the map on in this mode ('m2' | 'm3' | 'ffa') and queue ('ranked' | 'quick')? */
export function mapAllowed(id, mode, queue) {
  const o = MAP_OFF[id];
  return !o || (o[mode] !== false && o[queue] !== false);
}
const offEverywhere = (id) => { const o = MAP_OFF[id]; if (!o) return false; const m = MAPS[id]; return (m.ffa ? o.ffa === false : o.m2 === false && o.m3 === false) || (o.ranked === false && o.quick === false); };
function relist() {
  for (const [list, ffa] of [[TEAM_MAP_IDS, false], [FFA_MAP_IDS, true]]) {
    const next = MAP_IDS.filter((id) => !MAPS[id].range && !!MAPS[id].ffa === ffa && offered(id) && !UNLISTED.has(id) && !offEverywhere(id));
    list.length = 0; list.push(...next);
  }
}
export function applyMapOff(raw) { MAP_OFF = cleanMapOff(raw); relist(); return MAP_OFF; }
// in a browser the owner's switches come from the server (the lists are shared module state, so every menu sees them)
if (typeof location !== 'undefined' && typeof fetch === 'function') fetch('/api/tuning').then((r) => r.json()).then((j) => { if (j && j.mapoff) applyMapOff(j.mapoff); }).catch(() => {});
/** A theme with a map's weather (see cleanLook `env`) applied: fog, sun direction, sky top and horizon colours. */
export function applyEnv(theme, e) {
  const t = { ...theme };
  if (e.fogNear) t.fog = [e.fogNear, e.fogFar];
  if (e.sunAz !== undefined) { const az = e.sunAz * Math.PI / 180, el = e.sunEl * Math.PI / 180; t.sunDir = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)]; }
  if (e.skyTop || e.skyHorizon) t.sky = t.sky.map(([p, c]) => [p, p <= 0.3 && e.skyTop ? e.skyTop : p >= 0.46 && p <= 0.5 && e.skyHorizon ? e.skyHorizon : c]);
  return t;
}
/** Menu picture of a map: sky from top to horizon, then its floor. */
export function mapSwatch(t) { const hx = (c) => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c; return `linear-gradient(180deg, ${t.sky[0][1]}, ${t.sky[3][1]} 55%, ${hx(t.floor)} 56%, ${hx(t.haze)})`; }
/** Arena styles a custom map can wear (textures.js / kit.js know them) and the theme colours it may override. */
export const CUSTOM_STYLES = ['marble', 'forge', 'ice', 'brick', 'crypt', 'sandstone', 'dust', 'duststeel', 'dustcobble', 'forum', 'dustroof', 'glacier', 'smelter', 'dustplaza', 'overgrown', 'dustbazaar', 'dustvillage', 'dustharbor'];
/** Slots a custom map can put its own uploaded tileable picture on (dev panel, Maps > Textures). Each is an /uploads/t<id>.<ext> address. */
export const TEXTURE_SLOTS = ['wall', 'sand', 'floor'];
export const TEXTURE_URL = /^\/uploads\/t[0-9a-f]{10}\.(png|webp|jpg)$/;
export const MAX_DECOR = 24; // fires a custom map may place
export const CUSTOM_COLORS = ['haze', 'gold', 'accent', 'torch', 'stone', 'sand', 'floor']; // stone / sand / floor tint the style's textures (see world.js)
/** The optional look of a custom map from a saved or posted definition: { style?, colors?: {key: '#rrggbb'}, hidden? }. */
export function cleanLook(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  if (CUSTOM_STYLES.includes(raw.style)) out.style = raw.style;
  if (raw.colors && typeof raw.colors === 'object') {
    const c = {};
    for (const k of CUSTOM_COLORS) if (typeof raw.colors[k] === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.colors[k])) c[k] = raw.colors[k].toLowerCase();
    if (Object.keys(c).length) out.colors = c;
  }
  if (raw.textures && typeof raw.textures === 'object') {
    const t = {};
    for (const k of TEXTURE_SLOTS) if (typeof raw.textures[k] === 'string' && TEXTURE_URL.test(raw.textures[k])) t[k] = raw.textures[k];
    if (Object.keys(t).length) out.textures = t;
  }
  if (raw.env && typeof raw.env === 'object') { // the map's weather: fog distances, sun direction (degrees) and the two sky colours
    const e = {}, e0 = raw.env, num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null);
    const fn = num(e0.fogNear, 10, 300), ff = num(e0.fogFar, 40, 900);
    if (fn !== null && ff !== null) { e.fogNear = fn; e.fogFar = Math.max(ff, fn + 30); }
    const az = num(e0.sunAz, 0, 359), el = num(e0.sunEl, 5, 85);
    if (az !== null && el !== null) { e.sunAz = az; e.sunEl = el; }
    for (const k of ['skyTop', 'skyHorizon']) if (typeof e0[k] === 'string' && /^#[0-9a-fA-F]{6}$/.test(e0[k])) e[k] = e0[k].toLowerCase();
    if (Object.keys(e).length) out.env = e;
  }
  if (raw.fire && typeof raw.fire === 'object') { // the map's flames: strength (1 = normal, 0 = none) and an optional own colour (without one the flames keep the sheet's orange)
    const f = {}, i = Number(raw.fire.i);
    if (Number.isFinite(i)) f.i = +Math.max(0, Math.min(2.5, i)).toFixed(2);
    if (typeof raw.fire.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.fire.color)) f.color = raw.fire.color.toLowerCase();
    if (Object.keys(f).length) out.fire = f;
  }
  if (Array.isArray(raw.decor)) { // fires placed on the map (no collision): { k: 'fire', x, z, s: size 0.4 to 3 }
    const d = [];
    for (const p of raw.decor.slice(0, MAX_DECOR)) {
      const x = Number(p && p.x), z = Number(p && p.z), s = Number(p && p.s);
      if (!p || p.k !== 'fire' || !Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 200 || Math.abs(z) > 200) continue;
      d.push({ k: 'fire', x: +x.toFixed(2), z: +z.toFixed(2), s: Number.isFinite(s) ? +Math.max(0.4, Math.min(3, s)).toFixed(2) : 1 });
    }
    if (d.length) out.decor = d;
  }
  if (raw.hidden === true) out.hidden = true;
  if (raw.visual === false) out.visual = false; // a map made from one with a real model can leave the model out (the editor's view of the pieces)
  return out;
}
export function hideCustomMap(id) { UNLISTED.add(id); relist(); }

// ---------------------------------------------------------------- saved pieces, compact
// Saved maps keep their pieces as text (one line each: minX,maxX,minZ,maxZ,h,kind,ramp,y0,ceiling,tint, trailing zeros left off): a map like Dust 2
// is thousands of pieces, and the stores it is kept in (a free Upstash database holds 1 MB per value) are small.
const PACK_KINDS = ['cover', 'low', 'ramp', 'walkway', 'shield', 'temple', 'gate'];
/** Pieces (as cleanWallPiece returns them) -> text. */
export function packWalls(walls) {
  return walls.map((w) => {
    const f = [w.minX, w.maxX, w.minZ, w.maxZ, w.h, Math.max(0, PACK_KINDS.indexOf(w.kind)) + (w.disc ? 10 : 0), w.ramp ? RAMP_DIRS.indexOf(w.ramp) : 0, w.y0 || 0, w.roof ? 1 : 0, w.tint ? w.tint.slice(1) : ''];
    if (w.gate) f.push(`${w.gate.open}:${w.gate.dur}:${w.gate.dir}`);
    while (f.length > 8 && (f[f.length - 1] === 0 || f[f.length - 1] === '')) f.pop();
    return f.join(',');
  }).join('\n');
}
const unpackGate = (t) => { const [open, dur, dir] = String(t || '').split(':'); return cleanGate({ open: +open, dur: +dur, dir }); };
/** Text from packWalls -> pieces (not checked: run them through cleanWallPiece like any pieces from outside). */
export function unpackWalls(text) {
  if (typeof text !== 'string' || !text) return [];
  return text.split('\n').map((line) => {
    const f = line.split(',');
    const [minX, maxX, minZ, maxZ, h, k, r, y0] = f.slice(0, 8).map(Number), kind = PACK_KINDS[k % 10] || 'cover'; // (10 and up: the same kinds, round)
    return { minX, maxX, minZ, maxZ, h, kind, ...(k >= 10 ? { disc: true } : {}), ...(kind === 'ramp' ? { ramp: RAMP_DIRS[r] || 'px', y0: y0 || 0 } : kind === 'walkway' ? { y0 } : {}), ...(f[8] === '1' && kind === 'walkway' ? { roof: true } : {}), ...(/^[0-9a-fA-F]{6}$/.test(f[9] || '') ? { tint: '#' + f[9].toLowerCase() } : {}), ...(kind === 'gate' ? { gate: unpackGate(f[10]) } : {}) };
  });
}

// ---------------------------------------------------------------- wall pieces from the editor (shared by the server, the dev panel and the tests)
export const MAX_PIECES = 8000; // pieces on one map (the real Dust 2 map is thousands of small ones)
export const MAX_PIECE_H = 20; // the tallest piece
export const WALKWAY_MIN = 2.2; // the lowest a walkway's underside may be (a player is 1.8 tall)
export const RAMP_DIRS = ['px', 'nx', 'pz', 'nz'];
export const WALL_KINDS_BASIC = ['cover', 'low', 'shield', 'temple', 'walkway', 'ramp', 'gate'];
/**
 * One piece from the editor, checked and rounded: { minX, maxX, minZ, maxZ, h, kind } plus `y0` for a walkway (underside height) or
 * `y0` + `ramp` for a ramp (low end height and the way it rises). Returns { wall } or { error }.
 */
export function cleanWallPiece(w, lim) {
  if (!w || typeof w !== 'object') return { error: 'A piece is not valid.' };
  const [minX, maxX, minZ, maxZ, h] = [w.minX, w.maxX, w.minZ, w.maxZ, w.h].map(Number);
  if (![minX, maxX, minZ, maxZ, h].every(Number.isFinite) || minX >= maxX || minZ >= maxZ || Math.abs(minX) > lim || Math.abs(maxX) > lim || Math.abs(minZ) > lim || Math.abs(maxZ) > lim || h < 0.4 || h > MAX_PIECE_H) return { error: 'A piece has a size or position that does not fit the arena.' };
  const out = { minX: +minX.toFixed(2), maxX: +maxX.toFixed(2), minZ: +minZ.toFixed(2), maxZ: +maxZ.toFixed(2), h: +h.toFixed(2) };
  if (typeof w.tint === 'string' && /^#[0-9a-fA-F]{6}$/.test(w.tint)) out.tint = w.tint.toLowerCase(); // optional own colour of this piece
  const y0 = Number(w.y0) || 0;
  if (w.kind === 'gate') { // a gate: a solid box that opens on the round clock (gate.js); it stands on the ground
    if (h < GATE_MIN_H) return { error: `A gate must be at least ${GATE_MIN_H} m high.` };
    return { wall: { ...out, kind: 'gate', gate: cleanGate(w.gate) } };
  }
  if (RAMP_DIRS.includes(w.ramp)) {
    if (y0 < 0 || y0 > h) return { error: 'A ramp cannot end lower than it starts.' }; // y0 = h is a flat ramp: a raised floor you can step onto
    const run = w.ramp === 'px' || w.ramp === 'nx' ? maxX - minX : maxZ - minZ;
    if ((h - y0) / run > 1.0001) return { error: 'A ramp is too steep: it must be at least as long as it is high.' };
    return { wall: { ...out, kind: 'ramp', ramp: w.ramp, y0: +y0.toFixed(2) } };
  }
  if (y0 > 0) {
    if (y0 < WALKWAY_MIN || h - y0 < 0.2) return { error: `A walkway's underside must be at least ${WALKWAY_MIN} m up and it must be at least 0.2 m thick.` };
    return { wall: { ...out, kind: 'walkway', y0: +y0.toFixed(2), ...(w.roof === true ? { roof: true } : {}) } }; // roof: a ceiling or lintel, nothing walks on it (bots ignore it)
  }
  out.kind = ['cover', 'low', 'shield', 'temple'].includes(w.kind) ? w.kind : h < 2 ? 'low' : 'cover';
  if (w.disc === true) out.disc = true; // a round pillar, as wide as the piece
  return { wall: out };
}
