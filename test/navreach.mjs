// Every spawn point can walk to every other spawn on every map (bots use the layered nav: ground, ramps and walkways).
import { MAPS, MAP_IDS } from '../maps.js';
import { useMap, spawnHeight } from '../sim.js';
import * as nav from '../nav.js';
let bad = 0;
for (const id of Object.keys(MAPS)) {
  const m = MAPS[id]; useMap(id); nav.useNav(id);
  const pts = m.ffa || m.range ? (m.ffaSpawns || []) : [...(m.spawns || []), ...(m.spawns || []).map((s) => ({ x: -s.x, z: -s.z }))];
  if (pts.length < 2) continue;
  const node = (p) => nav.navNodeAt(p.x, spawnHeight(p.x, p.z), p.z);
  const f = nav.navFieldFrom(node(pts[0]));
  pts.forEach((p, i) => { if (i && !(f[node(p)] >= 0)) { bad++; console.log(`${id}: spawn ${i} (${p.x}, ${p.z}) cannot be reached from spawn 0`); } });
}
if (bad) { console.log('navreach: FAIL'); process.exit(1); }
console.log('navreach: ok');
