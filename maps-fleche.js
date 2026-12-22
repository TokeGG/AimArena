// The game's own arenas. Same format as maps.js: pure data, team maps point-mirrored ((x,z) has a twin at (-x,-z)).
// `piece` says what the arena model draws there (art/colosseum.py builds the model from this list, so what you see is what you hit).
// `round` is the radius of the arena floor (the marble wall around it), `rimH` the height of that wall.
const FLIPPED = (l) => l.flatMap((w) => [w, { ...w, x: -w.x, z: -w.z }]);
const wall = ({ x, z, r, h, kind }) => ({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, h, kind, disc: true }); // disc: truly round for steps and shots (sim.js)

// An open floor with round pillars on it and nothing else: the great fire in the middle, a ring of eight (four whole, four broken off high up),
// and four farther out (two whole, two worn down to stumps you can jump on). Under a quarter turn the ring lands on itself, which the baked light relies on.
const RING = 11.5, FAR = 19;
const at = (deg, dist) => ({ x: +(Math.sin(deg * Math.PI / 180) * dist).toFixed(3), z: +(Math.cos(deg * Math.PI / 180) * dist).toFixed(3), deg });
const CENTRE = [{ x: 0, z: 0, deg: 0, r: 2.3, h: 4.2, kind: 'cover', piece: 'altar' }];
const HALF = [
  ...[22.5, 112.5].map((d) => ({ ...at(d, RING), r: 1.15, h: 7.6, kind: 'cover', piece: 'pillar' })),
  ...[67.5, 157.5].map((d) => ({ ...at(d, RING), r: 1.15, h: 4.6, kind: 'cover', piece: 'broken' })),
  { ...at(45, FAR), r: 1.3, h: 7.6, kind: 'cover', piece: 'outer' },
  { ...at(135, FAR), r: 1.3, h: 1.1, kind: 'low', piece: 'stump' },
];

/** The arenas piece by piece, for the model builder. */
export const LAYOUTS = { colosseum: [...CENTRE, ...FLIPPED(HALF).map((w, i) => (i % 2 ? { ...w, deg: w.deg + 180 } : w))] };
export const RADIUS = 26, RIM_HEIGHT = 3.6;

// free-for-all and practice start points: twelve along the wall and four between the pillars, all at least 12 m apart
const FFA = [...Array.from({ length: 12 }, (_, i) => at(i * 30, 24)), ...[0, 90, 180, 270].map((d) => at(d, RING))].map(({ x, z }) => ({ x, z }));

const colosseum = {
  id: 'colosseum',
  name: 'Colosseum',
  tagline: 'The arena of the gods, by night',
  size: 26, round: RADIUS, rimH: RIM_HEIGHT,
  ffa: false,
  spawns: [{ x: -4, z: -22, yaw: Math.PI }, { x: 4, z: -22, yaw: Math.PI }, { x: 0, z: -23.4, yaw: Math.PI }],
  walls: LAYOUTS.colosseum.map(wall),
  hazards: [],
  style: 'dust',
  visual: {
    model: '/models/arenas/colosseum.glb?v=3', rev: 3, pbr: true, show: { x: 0, z: -8.6, face: -1 }, // show: where the menu's god stands
    // the light the arena was baked with (art/colosseum.py); theme.sunDir is the same moon
    light: { map: '/models/arenas/colosseum-light.glb?v=3', sky: '/models/arenas/night-sky.glb?v=3', env: '/models/arenas/night-env.glb?v=3', envGain: 1, seen: 0.7, skyGain: 1.2, sun: 3.2, sunColor: [0.62, 0.76, 1], exposure: 1, fire: 260, fog: [0x0c1220, 0.0045] },
    // the fires (x, height, z, size): the great altar first, then the bowls on the whole pillars and along the wall
    fires: [[0, 5.0, 0, 2.1], ...LAYOUTS.colosseum.filter((w) => w.piece === 'pillar' || w.piece === 'outer').map((w) => [w.x, 8.3, w.z, 1.15]), ...Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6 + Math.PI / 12; return [Math.sin(a) * 26.44, 4.68, Math.cos(a) * 26.44, 0.78]; })],
  },
  theme: {
    stars: false, fog: [60, 260], sunDir: [-0.42, 0.83, -0.55], floorLine: 'rgba(120,90,50,.25)', floorTint: 'rgba(40,30,20,.06)', torch: 0xff9a3c,
    haze: 0x0b1020, sky: [[0, '#070a16'], [0.3, '#0d1428'], [0.46, '#1a2338'], [0.5, '#2a2c3a'], [0.56, '#15121a'], [1, '#0a0809']],
    marble: 0x6d6458, marbleDark: 0x1c1a1f, sand: 0x5a4a38, sandDark: 0x2e261e, gold: 0xb98a3e,
    floor: '#5a4a38', hemi: [0x4a5c86, 0x2a2018, 0.9], moon: [0xb8ccff, 1.6], moonDisc: 0xe8eeff, moonHalo: 0x8fa6d8,
    ground: 0x14110f, mountain: 0x0c0d14, cloud: 0x1a2030, accent: 0xff9a3c,
  },
};

const { spawns, ...ring } = colosseum;
export const FLECHE_MAPS = { colosseum, colosseumffa: { ...ring, id: 'colosseumffa', name: 'Colosseum', tagline: 'Every god alone, around the great fire', ffa: true, ffaSpawns: FFA } };
const { id, name, tagline, ...place } = ring;
export const FLECHE_RANGE = { ...place, ffa: true, ffaSpawns: FFA }; // the practice range keeps its own id and name (maps.js)
