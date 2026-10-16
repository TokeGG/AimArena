#!/usr/bin/env node
// Quality numbers for the free-for-all maps: spawn spacing, cover coverage, longest sight lines, unreachable pockets, bot spread and CPU cost.
//   node scripts/ffa-metrics.mjs [mapId ...] [--play]      (--play: a 300 s bot match per map: spread, kills, CPU)
import { MAPS, FFA_MAP_IDS } from '../maps.js';
import { useMap, rayWalls, spawnHeight, PLAYER_H } from '../sim.js';
import * as nav from '../nav.js';
import { Room } from '../game.js';

const args = process.argv.slice(2), play = args.includes('--play');
const ids = args.filter((a) => !a.startsWith('--')).length ? args.filter((a) => !a.startsWith('--')) : FFA_MAP_IDS;
const out = {};
for (const id of ids) {
  const m = MAPS[id]; useMap(id); nav.useNav(id, true);
  const G = nav.G, N = G.N, half = G.half, res = { id, size: m.size, spawns: m.ffaSpawns.length, pieces: m.walls.length };
  // spawn spacing
  let mn = Infinity; const sp = m.ffaSpawns;
  for (let i = 0; i < sp.length; i++) for (let j = i + 1; j < sp.length; j++) mn = Math.min(mn, Math.hypot(sp[i].x - sp[j].x, sp[i].z - sp[j].z));
  res.minSpawnGap = +mn.toFixed(1);
  // ground cells a player can stand on (free ground cells), sampled every 2 m
  const pts = [];
  for (let iz = 1; iz < N - 1; iz += 2) for (let ix = 1; ix < N - 1; ix += 2) { const c = iz * N + ix; if (!G.blocked[c]) pts.push([-half + ix + 0.5, -half + iz + 0.5, c]); }
  // reachability from spawn 0 (ground layer only counted)
  const node = (p) => nav.navNodeAt(p.x, spawnHeight(p.x, p.z), p.z);
  const f = nav.navFieldFrom(node(sp[0]));
  const lost = pts.filter(([, , c]) => !(f[c] >= 0));
  res.unreachableGround = lost.length; res.groundSamples = pts.length;
  if (lost.length && lost.length < 200) res.lostAt = lost.slice(0, 6).map(([x, z]) => `${x},${z}`);
  // cover: solid piece >= 1 m high (ground piece, any size) / free-standing object (<= 8 m wide, <= 3.5 m high) within 10 m
  const solids = m.walls.filter((w) => !w.roof && !w.ramp && !(w.y0 && w.kind === 'walkway') && w.h >= 1);
  const objects = solids.filter((w) => w.h <= 3.5 && w.maxX - w.minX <= 8 && w.maxZ - w.minZ <= 8);
  const dist = (x, z, list) => { let b = Infinity; for (const w of list) { const d = Math.hypot(Math.max(w.minX - x, 0, x - w.maxX), Math.max(w.minZ - z, 0, z - w.maxZ)); if (d < b) b = d; } return b; };
  let c1 = 0, c2 = 0, open40 = 0, longest = 0, lsum = 0;
  const reach = pts.filter(([, , c]) => f[c] >= 0);
  let expo = 0, inner = 0;
  for (const [x, z] of reach) {
    const ds = dist(x, z, solids), isInner = ds >= 2; // (spots hugging a wall are left out of the sight numbers: nothing can be placed between them and the wall)
    if (ds <= 10) c1++;
    if (dist(x, z, objects) <= 10) c2++;
    if (!isInner) continue;
    let mx = 0, far = 0;
    for (let a = 0; a < 36; a++) { const th = (a / 36) * Math.PI * 2; const d = Math.min(rayWalls(x, 1.6, z, Math.cos(th), 0, Math.sin(th), 200), 200); if (d > mx) mx = d; if (d > 40) far++; }
    if (mx > longest) res.longestAt = `${x},${z}`;
    inner++; expo += far / 36;
    if (mx > 40) open40++; if (mx > longest) longest = mx; lsum += mx;
  }
  res.coverWithin10 = +(100 * c1 / reach.length).toFixed(1);
  res.freeCoverWithin10 = +(100 * c2 / reach.length).toFixed(1);
  res.longestSight = +longest.toFixed(1); res.avgLongestSight = +(lsum / inner).toFixed(1);
  res.pctSpotsWithLineOver40 = +(100 * open40 / inner).toFixed(1);
  res.avgDirectionsOver40m = +(100 * expo / inner).toFixed(1);
  if (play) {
    const room = new Room('ffa', id); room.phase = 'live'; room.phaseT = 0;
    let near = 0, nearN = 0, minNear = Infinity, close5 = 0, kills = 0, t0 = process.hrtime.bigint(), ticks = 0;
    const cells = new Set(), seenCells = new Set();
    for (let i = 0; i < 60 * 300 && room.phase !== 'matchEnd'; i++) {
      room.step(); ticks++;
      for (const e of room.events) if (e.k === 'kill') kills++;
      room.events.length = 0;
      if (i % 30 === 0) for (const p of room.players) if (p.alive) {
        let d = Infinity; for (const o of room.players) if (o !== p && o.alive) d = Math.min(d, Math.hypot(o.x - p.x, o.z - p.z));
        if (d < Infinity) { near += d; nearN++; if (d < minNear) minNear = d; if (d < 5) close5++; }
        seenCells.add(Math.floor((p.x + half) / 8) * 100 + Math.floor((p.z + half) / 8));
      }
    }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    res.play = { simSeconds: +(ticks / 60).toFixed(0), kills, avgNearestOther: +(near / nearN).toFixed(1), minNearestOther: +minNear.toFixed(1), samplesUnder5m: close5, samples: nearN, areaCoverage8m: +(100 * seenCells.size / reach.length * 4 * 4 * 0.25).toFixed(0) + '% (cells visited ' + seenCells.size + ')', cpuMs: +ms.toFixed(0), msPerTick: +(ms / ticks).toFixed(3) };
  }
  out[id] = res; console.log(JSON.stringify(res));
}
