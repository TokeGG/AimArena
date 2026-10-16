// Three big free-for-all maps in the spirit of Dust 2's layout (not copies): 120-145 m across, several lanes, two or three open "sites", tunnels and
// arches through the blocks, decks with ramps for overlooks, and cover everywhere (no empty killing fields). The pieces and the 28 well-spread
// spawn points of each live in mapdata-ffa.js (made by scripts/gen-ffa-maps.mjs; they are plain editor pieces).
import { BAZAAR_SIZE, BAZAAR_SPAWNS, BAZAAR_PIECES, VILLAGE_SIZE, VILLAGE_SPAWNS, VILLAGE_PIECES, HARBOR_SIZE, HARBOR_SPAWNS, HARBOR_PIECES } from './mapdata-ffa.js';

const THEME = (o) => ({ stars: false, fog: [90, 260], sunDir: [-0.5, 0.42, -0.76], floorLine: 'rgba(20,12,4,.55)', floorTint: 'rgba(255,230,190,.06)', torch: 0xffa850, ...o });
const copy = (list) => list.map((p) => ({ ...p }));

// ---------------------------------------------------------------- Bazaar Square (size 64): a market town around a central plaza, bright midday
const bazaar = {
  id: 'bazaar', name: 'Bazaar Square', tagline: 'Free-for-all: market town, big plaza, two open squares', size: BAZAAR_SIZE, ffa: true,
  ffaSpawns: BAZAAR_SPAWNS, walls: copy(BAZAAR_PIECES), hazards: [], style: 'dustbazaar',
  theme: THEME({
    haze: 0xc8b48c, fog: [110, 300], sunDir: [-0.35, 0.8, -0.45],
    sky: [[0, '#2f6cc0'], [0.3, '#5c9ae0'], [0.46, '#a8d0f4'], [0.5, '#fff0d0'], [0.56, '#d8bc86'], [1, '#a89068']],
    marble: 0xe0c898, marbleDark: 0xb08850, sand: 0xd8a860, sandDark: 0x9a6a38, gold: 0xf0c868,
    floor: '#c8a878', floorTint: 'rgba(255,235,200,.05)', hemi: [0xfff4dc, 0x8a6a48, 1.0], moon: [0xfff2dc, 1.7], moonDisc: 0xfffbe8, moonHalo: 0xffe8b0,
    torch: 0xffb860, ground: 0x8a6e48, mountain: 0xa88a60, cloud: 0xffffff, accent: 0xe05a3a,
  }),
  colors: { stone: '#f2dcb8', sand: '#e8c08a' },
};

// ---------------------------------------------------------------- Cobble Row (size 60): narrow lanes, a road that bends in from the corner, golden hour
const cobblerow = {
  id: 'cobblerow', name: 'Cobble Row', tagline: 'Free-for-all: narrow lanes, a bending road, walled yards', size: VILLAGE_SIZE, ffa: true,
  ffaSpawns: VILLAGE_SPAWNS, walls: copy(VILLAGE_PIECES), hazards: [], style: 'dustvillage',
  theme: THEME({
    haze: 0x7a4a38, fog: [70, 220], sunDir: [-0.8, 0.26, -0.5],
    sky: [[0, '#2a2a5a'], [0.3, '#8a5a7a'], [0.46, '#f09a62'], [0.5, '#ffd08a'], [0.56, '#a8603c'], [1, '#4a2c24']],
    marble: 0xd8b890, marbleDark: 0x8a5a40, sand: 0xa88058, sandDark: 0x6a4a30, gold: 0xffc070,
    floor: '#8a7058', floorTint: 'rgba(255,180,110,.07)', hemi: [0xffd0a0, 0x3a2420, 0.95], moon: [0xffc890, 1.5], moonDisc: 0xffe0b0, moonHalo: 0xff9a50,
    torch: 0xff9a40, ground: 0x4a3228, mountain: 0x6a4234, cloud: 0xf0a070, accent: 0xff9a40,
  }),
  colors: { stone: '#f0d8c0', floor: '#d8c4a8' },
};

// ---------------------------------------------------------------- Harbor Yard (size 72): stacked containers, warehouses and a quay, night under floodlights
const harbor = {
  id: 'harbor', name: 'Harbor Yard', tagline: 'Free-for-all: container stacks, warehouses, a crane quay', size: HARBOR_SIZE, ffa: true,
  ffaSpawns: HARBOR_SPAWNS, walls: copy(HARBOR_PIECES), hazards: [], style: 'dustharbor',
  theme: THEME({
    haze: 0x0c1a24, fog: [80, 250], sunDir: [-0.3, 0.6, -0.7],
    sky: [[0, '#02060c'], [0.3, '#08162a'], [0.46, '#143048'], [0.5, '#5a7a8a'], [0.56, '#102838'], [1, '#0c1a24']], stars: true,
    marble: 0x8a9aa4, marbleDark: 0x4a5a64, sand: 0xa89070, sandDark: 0x5a5048, gold: 0xffc060,
    floor: '#4a545a', floorTint: 'rgba(255,190,110,.06)', hemi: [0x9ab8d0, 0x1c2830, 0.95], moon: [0xcfe0f0, 1.35], moonDisc: 0xf0f6ff, moonHalo: 0x7ab0e0,
    torch: 0xffb050, ground: 0x0e1a22, mountain: 0x16283a, cloud: 0x3c5870, accent: 0xff9a30,
  }),
  colors: { stone: '#aebccb', floor: '#b8c4cc' },
};

export const FFA_BIG_MAPS = { bazaar, cobblerow, harbor };
