// Every spawn point can walk to every other spawn on every map (bots use the layered nav: ground, ramps and walkways), and on the big free-for-all
// map nearly all of the floor the bots can stand on is connected to the spawns (no pocket the bots would never leave or reach).
import { MAPS, MAP_IDS } from '../maps.js';
import { useMap, setGateTime, spawnHeight } from '../sim.js';
import * as nav from '../nav.js';
let bad = 0;
for (const id of Object.keys(MAPS)) {
  const m = MAPS[id]; useMap(id); setGateTime(99); nav.useNav(id, true);
  const pts = m.ffa || m.range ? (m.ffaSpawns || []) : [...(m.spawns || []), ...(m.spawns || []).map((s) => ({ x: -s.x, z: -s.z }))];
  if (pts.length < 2) continue;
  const node = (p) => nav.navNodeAt(p.x, spawnHeight(p.x, p.z), p.z);
  // from the first, the middle and the last spawn to all the others (so a one-way trap shows up too)
  for (const from of new Set([0, pts.length >> 1, pts.length - 1])) {
    const f = nav.navFieldFrom(node(pts[from]));
    pts.forEach((p, i) => { if (i !== from && !(f[node(p)] >= 0)) { bad++; console.log(`${id}: spawn ${i} (${p.x}, ${p.z}) cannot be reached from spawn ${from}`); } });
  }
  // nearly all the floor is connected to the spawns
  const G = nav.G, f = nav.navFieldFrom(node(pts[0]));
  let walkable = 0, reached = 0;
  for (let c = 0; c < G.NN; c++) {
    if (G.up[c]) { walkable++; if (f[G.NN + c] >= 0) reached++; } else if (!G.blocked[c]) { walkable++; if (f[c] >= 0) reached++; }
  }
  const pct = 100 * reached / walkable;
  if (pct < 99) { bad++; console.log(`${id}: only ${pct.toFixed(2)}% of the walkable cells are reachable from spawn 0`); }
  // no spawn is boxed in: the 8 cells around its node are mostly open (a bot that spawns has somewhere to go)
  for (const p of pts) { const n = node(p), c = n % G.NN, up = n >= G.NN; let open = 0; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = (c % G.N) + dx, z = Math.floor(c / G.N) + dz; if (x >= 0 && z >= 0 && x < G.N && z < G.N) { const cc = z * G.N + x; if (up ? G.up[cc] : !G.blocked[cc]) open++; } } if (open < 2) { bad++; console.log(`${id}: spawn (${p.x}, ${p.z}) is boxed in`); } }
}
if (bad) { console.log('navreach: FAIL'); process.exit(1); }
console.log('navreach: ok');
