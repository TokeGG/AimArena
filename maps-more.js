// More arenas: five team maps in five different places (a sunken forum, a rooftop skybridge, a night-time ice field, a foundry over lava and THE GATE)
// and two open free-for-all fields. Same piece format and rules as maps.js (point-symmetric team maps), kept in their own file.
// Open layouts on purpose: few walls, long sight lines, height from decks and ramps, cover from pillars and low walls.
const SHIELD_H = 3.5, DECK_Y0 = 2.2, DECK_H = 2.5, RAMP_H = DECK_H + 0.45;
const FLIP = { px: 'nx', nx: 'px', pz: 'nz', nz: 'pz' }, FLIP_G = { up: 'up', down: 'down', px: 'nx', nx: 'px', pz: 'nz', nz: 'pz' };
const box = (cx, cz, w, d, h, kind, opt) => ({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, h, kind, ...opt });
const deck = (x, z, w, d) => [x, z, w, d, DECK_H, 'walkway', { y0: DECK_Y0 }];
const ramp = (x, z, w, d, dir) => [x, z, w, d, RAMP_H, 'ramp', { ramp: dir, y0: 0 }];
const gate = (x, z, w, d, h, g) => [x, z, w, d, h, 'gate', { gate: g }];
function build(centre, half) {
  const walls = [];
  for (const [x, z, w, d, h, kind, opt] of centre) walls.push(box(x, z, w, d, h, kind || (h < 2 ? 'low' : 'cover'), opt));
  for (const [x, z, w, d, h, kind, opt] of half) {
    const k = kind || (h < 2 ? 'low' : 'cover');
    walls.push(box(x, z, w, d, h, k, opt));
    let o2 = opt;
    if (opt && opt.ramp) o2 = { ...opt, ramp: FLIP[opt.ramp] };
    if (opt && opt.gate) o2 = { ...opt, gate: { ...opt.gate, dir: FLIP_G[opt.gate.dir] } };
    walls.push(box(-x, -z, w, d, h, k, o2));
  }
  return walls;
}
const mirrorHaz = (list) => { const out = []; for (const [x, z, r] of list) { out.push({ x, z, r }); if (x !== 0 || z !== 0) out.push({ x: -x, z: -z, r }); } return out; };
const THEME = (o) => ({ stars: false, fog: [70, 230], sunDir: [-0.5, 0.42, -0.76], floorLine: 'rgba(20,12,4,.55)', floorTint: 'rgba(255,230,190,.06)', torch: 0xffa850, ...o });
const teamSpawns = (x, z, yaw) => [{ x: -x, z, yaw }, { x, z, yaw }, { x: 0, z: z + Math.sign(z) * 1.5, yaw }];

// ---------------------------------------------------------------- Sunken Forum (size 34): a sunken amphitheatre, a raised dais in the middle, a ring of pillars
const forum = {
  id: 'forum', name: 'Sunken Forum', tagline: 'Medium and open: a raised dais ringed by pillars', size: 34, ffa: false,
  spawns: [{ x: -3, z: -30, yaw: Math.PI }, { x: 3, z: -30, yaw: Math.PI }, { x: 0, z: -28.5, yaw: Math.PI }],
  walls: build([
    deck(0, 0, 12, 12), // the dais
    [0, 0, 3, 3, 3], // an altar block on the dais
  ], [
    [0, -25, 16, 1.2, SHIELD_H, 'shield'], // screen in front of the base
    ramp(0, -9.25, 3, 6.5, 'pz'), // stairs up onto the dais from the base side (the twin climbs the far side)
    ramp(-9.25, 0, 6.5, 3, 'px'), // and from the flank
    [-17, -8, 1.6, 1.6, 3], [-17, 8, 1.6, 1.6, 3], [-10, -16, 1.6, 1.6, 3], [10, -16, 1.6, 1.6, 3], // the ring of pillars (the twins complete it)
    [-24, -4, 4, 1.2, 1.0], [-6, -20, 5, 1.2, 1.0],
    deck(-27, 12, 6, 8), ramp(-27, 4.75, 3, 6.5, 'pz'), // a box seat on each flank
  ]),
  hazards: [], style: 'forum',
  theme: THEME({
    haze: 0x1c1410, fog: [80, 240], sunDir: [-0.6, 0.3, -0.7], sky: [[0, '#241a3a'], [0.3, '#6a4a6a'], [0.46, '#e2905a'], [0.5, '#ffd08a'], [0.56, '#9a5a3a'], [1, '#1c1410']],
    marble: 0xd8c8a8, marbleDark: 0x9a8a68, sand: 0xc8a878, sandDark: 0x8a6a48, gold: 0xf0c868,
    floor: '#b89a6a', hemi: [0xffe0b0, 0x4a3420, 1.05], moon: [0xffd8a0, 1.35], moonDisc: 0xfff0c8, moonHalo: 0xffa850,
    torch: 0xffb050, ground: 0x3a2a18, mountain: 0x5a4028, cloud: 0xe0a070, accent: 0xf0c868,
  }),
  colors: { stone: '#e8dcc0' },
};

// ---------------------------------------------------------------- Skybridge (size 38): rooftops joined by catwalks
const skybridge = {
  id: 'skybridge', name: 'Skybridge', tagline: 'Large and open: rooftops, a long catwalk and a night skyline', size: 38, ffa: false,
  spawns: [{ x: -34, z: -3, yaw: -Math.PI / 2 }, { x: -34, z: 3, yaw: -Math.PI / 2 }, { x: -35.5, z: 0, yaw: -Math.PI / 2 }],
  walls: build([
    deck(0, 0, 20, 5), // the skybridge
    [0, 0, 3, 3, 3], // a rooftop access hut in the middle of the bridge's shadow
  ], [
    [-30, 0, 1.2, 14, SHIELD_H, 'shield'], // base screen
    ramp(-13.25, 0, 6.5, 3, 'px'), // up onto the bridge from the base side (twin: the far end)
    deck(-10, -22, 16, 5), ramp(-20.25, -22, 6.5, 3, 'px'), // an outer catwalk on each side
    [-14, 12, 3, 3, 3], [-6, -10, 3, 3, 3], // vents and water tanks
    [-22, 14, 4, 1.2, 1.0], [-6, 20, 5, 1.2, 1.0], [-18, -8, 1.2, 4, 1.0],
  ]),
  hazards: [], style: 'dustroof',
  theme: THEME({
    haze: 0x0c1020, fog: [60, 220], sunDir: [-0.3, 0.7, -0.6], sky: [[0, '#02030a'], [0.3, '#0a1030'], [0.46, '#1c2a5a'], [0.5, '#e08a5a'], [0.56, '#2a2a4a'], [1, '#0c1020']], stars: true,
    marble: 0x8a90a8, marbleDark: 0x4a5068, sand: 0x7a7a8a, sandDark: 0x3c3c4c, gold: 0xffc060,
    floor: '#4a4e5a', floorTint: 'rgba(160,190,255,.06)', hemi: [0x8a9ad0, 0x1c2030, 0.95], moon: [0xc8d8ff, 1.2], moonDisc: 0xf0f4ff, moonHalo: 0x7a9aff,
    torch: 0xffb060, ground: 0x0c1020, mountain: 0x161c34, cloud: 0x3c4a78, accent: 0xffc060,
  }),
  colors: { stone: '#c8d0e8', floor: '#aab0c8' },
};

// ---------------------------------------------------------------- Frostfield (size 36): a night-time ice field with islands of cover
const frostfield = {
  id: 'frostfield', name: 'Frostfield', tagline: 'Medium and wide open: islands of ice cover under the stars', size: 36, ffa: false,
  spawns: [{ x: -3, z: -32, yaw: Math.PI }, { x: 3, z: -32, yaw: Math.PI }, { x: 0, z: -30.5, yaw: Math.PI }],
  walls: build([
    [0, 0, 5, 5, 3, 'temple'], // a frozen monolith in the middle
  ], [
    [0, -26, 14, 1.2, SHIELD_H, 'shield'],
    [-14, -12, 3, 3, 3], [-16.1, -12, 1.2, 4.4, 1.0], [-14, -14.1, 4.4, 1.2, 1.0], // an island of ice
    [12, 6, 3, 3, 3], [14.1, 6, 1.2, 4.4, 1.0],
    [-4, 12, 5, 1.2, 1.0], [-26, 6, 3, 3, 3],
    deck(10, -14, 8, 6), ramp(10, -7.75, 3, 6.5, 'nz'), // a snow bank to climb
  ]),
  hazards: [], style: 'glacier',
  theme: THEME({
    haze: 0x0a1424, fog: [90, 260], sunDir: [-0.4, 0.5, -0.8], sky: [[0, '#02040c'], [0.3, '#06143a'], [0.46, '#123a70'], [0.5, '#5aa0d8'], [0.56, '#102c58'], [1, '#0a1424']], stars: true,
    marble: 0xa8c8e8, marbleDark: 0x6a88a8, sand: 0xc8dcf0, sandDark: 0x7a98b8, gold: 0xa8e0ff,
    floor: '#b8d0e8', floorTint: 'rgba(190,225,255,.08)', hemi: [0xa0c8ff, 0x203050, 1.0], moon: [0xd0e4ff, 1.35], moonDisc: 0xf4faff, moonHalo: 0x80b8ff,
    torch: 0x90d8ff, fire: 0x90d8ff, ground: 0x0c1830, mountain: 0x1c3050, cloud: 0x5078a8, accent: 0xa8e0ff,
  }),
};

// ---------------------------------------------------------------- Smelter (size 32): foundry platforms over lava
const smelter = {
  id: 'smelter', name: 'Smelter', tagline: 'Medium: a catwalk over a lava pit, hot ground on the flanks', size: 32, ffa: false,
  spawns: [{ x: -3, z: -28, yaw: Math.PI }, { x: 3, z: -28, yaw: Math.PI }, { x: 0, z: -26.5, yaw: Math.PI }],
  walls: build([
    deck(0, 0, 4, 14), // the catwalk over the central pit
  ], [
    [0, -22, 14, 1.2, SHIELD_H, 'shield'],
    ramp(0, -10.25, 3, 6.5, 'pz'), // onto the catwalk (the twin: the far end)
    [-13, -5.5, 3, 3, 3], [-13, 5.5, 3, 3, 3], [-9, -14, 5, 1.2, 1.0], [-22, 0, 1.2, 5, 1.0],
    deck(-20, 12, 8, 6), ramp(-20, 5.75, 3, 6.5, 'pz'),
  ]),
  hazards: mirrorHaz([[0, 0, 5], [-12, 0, 3]]), style: 'smelter',
  theme: THEME({
    haze: 0x1a0c08, fog: [45, 150], sunDir: [-0.2, 0.55, -0.7], sky: [[0, '#0a0404'], [0.3, '#2a0e08'], [0.46, '#7a2a10'], [0.5, '#ff7a28'], [0.56, '#4a1a0c'], [1, '#1a0c08']],
    marble: 0x6a5a54, marbleDark: 0x3a302c, sand: 0x5a4a44, sandDark: 0x2c2420, gold: 0xff9040,
    floor: '#4a3c36', floorTint: 'rgba(255,120,40,.06)', hemi: [0xff9a60, 0x2a100a, 0.95], moon: [0xffb070, 1.2], moonDisc: 0xffd0a0, moonHalo: 0xff6a20,
    torch: 0xff7a30, fireI: 1.3, ground: 0x180a06, mountain: 0x2a1410, cloud: 0x7a3418, accent: 0xff8a30,
  }),
};

// ---------------------------------------------------------------- THE GATE (size 36): two closed starting areas, a gate in front of each, and an open arena with four pillars
// Both gates open (rise into their lintels) a few seconds after the round goes live; until then nobody can leave or see out.
const GATE = { open: 3, dur: 2.5, dir: 'up' };
const thegate = {
  id: 'thegate', name: 'THE GATE', tagline: 'Gates open, then fight around four pillars', size: 36, ffa: false,
  spawns: [{ x: -3, z: -31, yaw: Math.PI }, { x: 3, z: -31, yaw: Math.PI }, { x: 0, z: -29.5, yaw: Math.PI }],
  walls: build([], [
    gate(0, -24, 12, 1.6, 5, GATE), // the gate in front of each start area (the twin faces the other way)
    [-21, -24, 30, 1.6, SHIELD_H, 'shield'], [21, -24, 30, 1.6, SHIELD_H, 'shield'], // the walls either side of it, edge to edge
    [-12, -10, 4, 4, 5, 'temple'], [12, -10, 4, 4, 5, 'temple'], // the four pillars: one in each quarter of the open arena (the twins make four)
    [-26, -29, 4, 1.2, 1.0], [26, -33, 4, 1.2, 1.0], // crates in the start areas
  ]),
  hazards: [], style: 'dustplaza',
  theme: THEME({
    haze: 0x7a6a50, fog: [110, 300], sunDir: [-0.5, 0.65, -0.55], sky: [[0, '#3a6ab0'], [0.3, '#6a9ad8'], [0.46, '#b8d4f0'], [0.5, '#f8e8c0'], [0.56, '#d0b078'], [1, '#7a6a50']],
    marble: 0xd8c8a0, marbleDark: 0xa08a60, sand: 0xc8a068, sandDark: 0x8a6a40, gold: 0xf0c060,
    floor: '#c0a070', floorTint: 'rgba(255,235,190,.05)', hemi: [0xfff4e0, 0x6a5a40, 1.0], moon: [0xfff2dc, 1.6], moonDisc: 0xfffbe8, moonHalo: 0xffe0a0,
    torch: 0xffb060, ground: 0x6a5a40, mountain: 0x8a7050, cloud: 0xfff0d8, accent: 0xf0c060,
  }),
};

// ---------------------------------------------------------------- free-for-all fields (not symmetric)
const ring = (n, r, off = 0, sy = 1) => Array.from({ length: n }, (_, i) => { const a = off + (i / n) * Math.PI * 2; return { x: +(Math.cos(a) * r).toFixed(1), z: +(Math.sin(a) * r * sy).toFixed(1) }; });
const FFA_SPAWNS_A = [{ x: -39, z: -39 }, { x: -39, z: 39 }, { x: 39, z: -39 }, { x: 39, z: 39 }, { x: -35, z: -23 }, { x: -23, z: 35 }, ...ring(8, 34, 0.2), ...ring(6, 16, 0.6)]; // 20 spots, 12 m or more apart (a match has 8 players)
const FFA_SPAWNS_A_OK = FFA_SPAWNS_A.filter((s) => !(s.x === -13.2 && s.z === -9)); // (that ring spot sat on an ice-deck ramp)
const frozenlake = {
  id: 'frozenlake', name: 'Frozen Lake', tagline: 'Free-for-all: a wide frozen lake with ice islands', size: 44, ffa: true,
  ffaSpawns: FFA_SPAWNS_A_OK,
  walls: [
    box(0, 0, 6, 6, 4, 'temple'), box(-22, -6, 4, 4, 3, 'cover'), box(22, 6, 4, 4, 3, 'cover'), box(6, -24, 4, 4, 3, 'cover'), box(-6, 24, 4, 4, 3, 'cover'),
    box(-12, 14, 6, 1.2, 1, 'low'), box(12, -14, 6, 1.2, 1, 'low'), box(-26, 22, 1.2, 6, 1, 'low'), box(26, -22, 1.2, 6, 1, 'low'),
    ...[[-14, -16], [16, 18]].flatMap(([x, z]) => [box(x, z, 8, 6, DECK_H, 'walkway', { y0: DECK_Y0 }), box(x, z + (z < 0 ? 6.25 : -6.25), 3, 6.5, RAMP_H, 'ramp', { ramp: z < 0 ? 'nz' : 'pz', y0: 0 })]),
  ],
  hazards: [], style: 'glacier',
  theme: { ...frostfield.theme },
};
const FFA_SPAWNS_B = [...ring(8, 36, 0.4), ...ring(6, 18, 0.1), { x: -37, z: -37 }, { x: -37, z: 37 }, { x: 37, z: -37 }, { x: 37, z: 37 }, { x: 0, z: -29 }, { x: 0, z: 29 }];
const overgrown = {
  id: 'overgrown', name: 'Overgrown Ruins', tagline: 'Free-for-all: mossy ruins with open courts and broken arches', size: 42, ffa: true,
  ffaSpawns: FFA_SPAWNS_B,
  walls: [
    box(0, 0, 10, 10, DECK_H, 'walkway', { y0: DECK_Y0 }), box(0, 7.25, 3, 6.5, RAMP_H, 'ramp', { ramp: 'nz', y0: 0 }), box(-7.25, 0, 6.5, 3, RAMP_H, 'ramp', { ramp: 'px', y0: 0 }),
    box(-20, -18, 2, 2, 3, 'cover'), box(-12, -24, 2, 2, 3, 'cover'), box(20, 18, 2, 2, 3, 'cover'), box(12, 24, 2, 2, 3, 'cover'),
    box(22, -16, 2, 2, 3, 'cover'), box(-22, 16, 2, 2, 3, 'cover'), box(-28, 0, 1.4, 8, 3, 'cover'), box(28, 0, 1.4, 8, 3, 'cover'),
    box(14, -4, 5, 1.2, 1, 'low'), box(-14, 4, 5, 1.2, 1, 'low'), box(0, -18, 6, 1.2, 1, 'low'), box(0, 18, 6, 1.2, 1, 'low'),
    box(-30, -26, 12, 1.6, 3, 'cover'), box(30, 26, 12, 1.6, 3, 'cover'),
  ],
  hazards: [], style: 'overgrown',
  theme: THEME({
    haze: 0x20301c, fog: [90, 260], sunDir: [-0.4, 0.6, -0.6], sky: [[0, '#1c3a4a'], [0.3, '#4a8a7a'], [0.46, '#a8d0a0'], [0.5, '#f0e8b0'], [0.56, '#6a8a50'], [1, '#20301c']],
    marble: 0x9aa890, marbleDark: 0x5a6a54, sand: 0x8a7a50, sandDark: 0x4a4028, gold: 0xe8d070,
    floor: '#5a6a44', floorTint: 'rgba(180,255,150,.05)', hemi: [0xe8fcd0, 0x303c20, 1.0], moon: [0xfff4d0, 1.4], moonDisc: 0xfffbe0, moonHalo: 0xd8f0a0,
    torch: 0xffc060, ground: 0x28381c, mountain: 0x3a5030, cloud: 0xe8f0d0, accent: 0xe8d070,
  }),
};

export const MORE_MAPS = { forum, skybridge, frostfield, smelter, thegate, frozenlake, overgrown };
