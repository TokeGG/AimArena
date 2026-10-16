#!/usr/bin/env node
// Generates mapdata-ffa.js: the pieces and spawn points of the big free-for-all maps (Bazaar Square, Cobble Row, Harbor Yard).
// The result is plain editor pieces (open the maps in the map editor and edit them like any other map); this script only saves laying them out by hand.
//   node scripts/gen-ffa-maps.mjs            write mapdata-ffa.js (pieces from the layouts below, cover and spawns worked out for each)
//   node scripts/gen-ffa-maps.mjs --ascii bazaar|village|harbor     print a plan of one map instead
// Layout rules: lanes of 6-12 m between blocks, tunnels and arches through the blocks, decks with ramps for overlooks, and free-standing cover
// added until every walkable spot has cover within 9 m and no sight line at eye height is longer than SIGHT_MAX.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../mapdata-ffa.js', import.meta.url));
const SIGHT_MAX = 40, COVER_R = 9, SPAWNS = 28, SPAWN_GAP = 17;
const BLOCK = ['cluster', 'stack', 'tall', 'pillar', 'shed', 'container', 'stackc']; // object kinds that stop an eye-height line
const DECK_Y0 = 2.2, DECK_H = 2.5, RAMP_H = 2.95, RAMP_LEN = 6.5;

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

class Plan {
  constructor(size, seed) { this.size = size; this.P = []; this.R = rng(seed); this.objs = 0; }
  add(minX, maxX, minZ, maxZ, h, kind, extra = {}) { const p = { minX, maxX, minZ, maxZ, h, kind, ...extra }; this.P.push(p); return p; }
  block(x0, x1, z0, z1, h = 6) { return this.add(x0, x1, z0, z1, h, 'cover'); }
  low(x0, x1, z0, z1, h = 1) { return this.add(x0, x1, z0, z1, h, 'low'); }
  perimeter(t = 2, h = 7) { const S = this.size; this.block(-S, S, -S, -S + t, h); this.block(-S, S, S - t, S, h); this.block(-S, -S + t, -S + t, S - t, h); this.block(S - t, S, -S + t, S - t, h); }
  /** A building with tunnels through it: `tx` lists x centres of north-south tunnels, `tz` z centres of east-west ones (width tw). */
  hall(x0, x1, z0, z1, h, { tx = [], tz = [], tw = 4, lintel = 3.4 } = {}) {
    // split along x at the tunnels, then along z
    const cut = (a, b, list) => { const segs = []; let s = a; for (const c of [...list].sort((p, q) => p - q)) { if (c - tw / 2 > s) segs.push([s, c - tw / 2]); s = c + tw / 2; } if (s < b) segs.push([s, b]); return segs; };
    const xs = cut(x0, x1, tx);
    for (const [a, b] of xs) {
      for (const [c, d] of cut(z0, z1, tz)) this.block(a, b, c, d, h);
    }
    for (const c of tx) this.add(c - tw / 2, c + tw / 2, z0, z1, h, 'walkway', { y0: lintel, roof: true });
    for (const c of tz) {
      // a tunnel across: the pieces already left a gap in z; roof it over the full x extent (outside the x tunnels)
      for (const [a, b] of xs) this.add(a, b, c - tw / 2, c + tw / 2, h, 'walkway', { y0: lintel, roof: true });
    }
  }
  /** A walled yard: a ring of walls of thickness t with doors ({side:'n'|'s'|'e'|'w', c:centre, w:width}). */
  court(x0, x1, z0, z1, h, doors, t = 3, sides = 'nsew') {
    const seg = (a, b, list) => { const out = []; let s = a; for (const d of [...list].sort((p, q) => p.c - q.c)) { if (d.c - d.w / 2 > s) out.push([s, d.c - d.w / 2]); s = d.c + d.w / 2; } if (s < b) out.push([s, b]); return out; };
    const at = (side) => doors.filter((d) => d.side === side);
    if (sides.includes('n')) { for (const [a, b] of seg(x0, x1, at('n'))) this.block(a, b, z0, z0 + t, h); for (const d of at('n')) this.add(d.c - d.w / 2, d.c + d.w / 2, z0, z0 + t, h, 'walkway', { y0: 3.4, roof: true }); }
    if (sides.includes('s')) { for (const [a, b] of seg(x0, x1, at('s'))) this.block(a, b, z1 - t, z1, h); for (const d of at('s')) this.add(d.c - d.w / 2, d.c + d.w / 2, z1 - t, z1, h, 'walkway', { y0: 3.4, roof: true }); }
    if (sides.includes('w')) { for (const [a, b] of seg(z0 + t, z1 - t, at('w'))) this.block(x0, x0 + t, a, b, h); for (const d of at('w')) this.add(x0, x0 + t, d.c - d.w / 2, d.c + d.w / 2, h, 'walkway', { y0: 3.4, roof: true }); }
    if (sides.includes('e')) { for (const [a, b] of seg(z0 + t, z1 - t, at('e'))) this.block(x1 - t, x1, a, b, h); for (const d of at('e')) this.add(x1 - t, x1, d.c - d.w / 2, d.c + d.w / 2, h, 'walkway', { y0: 3.4, roof: true }); }
  }
  /** A raised deck with a ramp on one side ('n' | 's' | 'e' | 'w' = the side the ramp climbs from). */
  deck(x0, x1, z0, z1, side, rc) {
    this.add(x0, x1, z0, z1, DECK_H, 'walkway', { y0: DECK_Y0 });
    const w = 4, cx = rc ?? (x0 + x1) / 2, cz = rc ?? (z0 + z1) / 2;
    if (side === 'n') this.add(cx - w / 2, cx + w / 2, z0 - RAMP_LEN, z0, RAMP_H, 'ramp', { ramp: 'pz', y0: 0 });
    if (side === 's') this.add(cx - w / 2, cx + w / 2, z1, z1 + RAMP_LEN, RAMP_H, 'ramp', { ramp: 'nz', y0: 0 });
    if (side === 'w') this.add(x0 - RAMP_LEN, x0, cz - w / 2, cz + w / 2, RAMP_H, 'ramp', { ramp: 'px', y0: 0 });
    if (side === 'e') this.add(x1, x1 + RAMP_LEN, cz - w / 2, cz + w / 2, RAMP_H, 'ramp', { ramp: 'nx', y0: 0 });
  }
  // ---- queries on the ground-level solids
  solids() { return this.P.filter((p) => !(p.roof) && p.kind !== 'ramp' && !(p.y0 && p.kind === 'walkway')); }
  /** does the rect (grown by m) touch any piece (ramps, decks and roofs too)? */
  hits(r, m) { return this.P.some((p) => r.minX - m < p.maxX && r.maxX + m > p.minX && r.minZ - m < p.maxZ && r.maxZ + m > p.minZ); }
  /** like hits(), but an object may stand right against a big building (cover along a wall) instead of keeping `m` metres from it */
  hitsTouch(r, m) {
    let touching = false;
    for (const p of this.P) {
      const gap = Math.max(r.minX - p.maxX, p.minX - r.maxX, r.minZ - p.maxZ, p.minZ - r.maxZ);
      if (gap >= m) continue;
      const big = !p.roof && p.kind === 'cover' && (p.maxX - p.minX) * (p.maxZ - p.minZ) >= 60;
      if (big && gap >= -0.01 && gap <= 0.25) { touching = true; continue; }
      return true;
    }
    return !touching;
  }
  inside(r, m = 3) { const S = this.size - m; return r.minX >= -S && r.maxX <= S && r.minZ >= -S && r.maxZ <= S; }
  // ---- free-standing cover
  /** Try to put a cover object centred near (x, z); returns true when it fit with `clear` metres round it. */
  object(x, z, kind, clear = 3, touch = false) {
    const R = this.R, xo = () => (this.ori ? this.ori === 'x' : R() < 0.5);
    const shapes = {
      stack: () => { const o = xo(); const a = o ? [x - 1, x + 1, z - 1, z + 1] : [x - 1, x + 1, z - 1, z + 1]; return [[a[0], a[1], a[2], a[3], 2.4, 'cover'], o ? [x + 1, x + 3, z - 1, z + 1, 1.1, 'low'] : [x - 1, x + 1, z + 1, z + 3, 1.1, 'low']]; },
      wall: () => (xo() ? [[x - 3, x + 3, z - 0.6, z + 0.6, 1.1, 'low']] : [[x - 0.6, x + 0.6, z - 3, z + 3, 1.1, 'low']]),
      tall: () => (xo() ? [[x - 2.5, x + 2.5, z - 0.6, z + 0.6, 2.6, 'cover']] : [[x - 0.6, x + 0.6, z - 2.5, z + 2.5, 2.6, 'cover']]),
      cluster: () => { const o = xo(), f = R() < 0.5 ? 1 : -1; return o ? [[x - 2, x, z - 1, z + 1, 2.4, 'cover'], [x, x + 2, z - 1, z + 1, 1.1, 'low'], [x - 2, x + 2, z + f * 1.6 - 0.6, z + f * 1.6 + 0.6, 1.1, 'low'].map((v, i) => (i === 2 || i === 3 ? v : v))] : [[x - 1, x + 1, z - 2, z, 2.4, 'cover'], [x - 1, x + 1, z, z + 2, 1.1, 'low'], [x + f * 1.6 - 0.6, x + f * 1.6 + 0.6, z - 2, z + 2, 1.1, 'low']]; },
      pillar: () => [[x - 0.8, x + 0.8, z - 0.8, z + 0.8, 3.2, 'cover']],
      shed: () => [[x - 1.5, x + 1.5, z - 1.5, z + 1.5, 2.6, 'cover']],
      crates: () => [[x - 1, x + 1, z - 1, z + 1, 1.1, 'low'], [x + 1, x + 3, z - 1, z + 1, 1.1, 'low'], [x - 1, x + 1, z + 1, z + 3, 1.1, 'low']],
      container: () => (xo() ? [[x - 3, x + 3, z - 1.2, z + 1.2, 2.6, 'cover']] : [[x - 1.2, x + 1.2, z - 3, z + 3, 2.6, 'cover']]),
      stackc: () => (xo() ? [[x - 3, x + 3, z - 1.2, z + 1.2, 5.2, 'cover']] : [[x - 1.2, x + 1.2, z - 3, z + 3, 5.2, 'cover']]),
    };
    let parts = shapes[kind]();
    const bounds = (ps) => ({ minX: Math.min(...ps.map((q) => q[0])), maxX: Math.max(...ps.map((q) => q[1])), minZ: Math.min(...ps.map((q) => q[2])), maxZ: Math.max(...ps.map((q) => q[3])) });
    if (touch) { // slide it against the nearest big building that faces it (within 3 m), leaving 2 cm
      const b0 = bounds(parts); let best = null;
      for (const p of this.P) {
        if (p.roof || p.kind !== 'cover' || (p.maxX - p.minX) * (p.maxZ - p.minZ) < 60) continue;
        const gx = Math.max(b0.minX - p.maxX, p.minX - b0.maxX), gz = Math.max(b0.minZ - p.maxZ, p.minZ - b0.maxZ);
        if (gz < 0 && gx > 0.03 && gx < 3 && (!best || gx < best.g)) best = { g: gx, dx: (b0.minX > p.maxX ? -1 : 1) * (gx - 0.02), dz: 0 };
        if (gx < 0 && gz > 0.03 && gz < 3 && (!best || gz < best.g)) best = { g: gz, dx: 0, dz: (b0.minZ > p.maxZ ? -1 : 1) * (gz - 0.02) };
      }
      if (best) parts = parts.map((q) => [q[0] + best.dx, q[1] + best.dx, q[2] + best.dz, q[3] + best.dz, q[4], q[5]]);
    }
    const box = { minX: Math.min(...parts.map((p) => p[0])), maxX: Math.max(...parts.map((p) => p[1])), minZ: Math.min(...parts.map((p) => p[2])), maxZ: Math.max(...parts.map((p) => p[3])) };
    if (!this.inside(box, touch ? 2 : 3) || (touch ? this.hitsTouch(box, clear) : this.hits(box, clear))) return false;
    const made = parts.map((p) => this.add(p[0], p[1], p[2], p[3], p[4], p[5]));
    (this.placed ||= []).push({ made, box });
    this.objs++;
    return true;
  }
  // ---- grid helpers for the passes
  walkable(step = 2) {
    const S = this.size, pts = [], sol = this.solids(), up = this.P.filter((p) => p.kind === 'ramp');
    for (let x = -S + step / 2; x < S; x += step) for (let z = -S + step / 2; z < S; z += step) {
      if (sol.some((p) => x > p.minX - 0.7 && x < p.maxX + 0.7 && z > p.minZ - 0.7 && z < p.maxZ + 0.7)) continue;
      if (up.some((p) => x > p.minX - 0.1 && x < p.maxX + 0.1 && z > p.minZ - 0.1 && z < p.maxZ + 0.1)) continue;
      pts.push([x, z]);
    }
    return pts;
  }
  /** Distance from a point to the nearest ground solid at least 1 m high (0 inside). */
  coverDist(x, z, sol) { let best = Infinity; for (const p of sol) { if (p.h < 1) continue; const dx = Math.max(p.minX - x, 0, x - p.maxX), dz = Math.max(p.minZ - z, 0, z - p.maxZ); const d = Math.hypot(dx, dz); if (d < best) best = d; } return best; }
  /** Length of an eye-height (1.6 m) ray from (x, z) in direction (dx, dz), up to `max`. */
  ray(x, z, dx, dz, max, sol) {
    const S = this.size; let best = max;
    const tb = Math.min(dx > 1e-9 ? (S - x) / dx : dx < -1e-9 ? (-S - x) / dx : Infinity, dz > 1e-9 ? (S - z) / dz : dz < -1e-9 ? (-S - z) / dz : Infinity);
    best = Math.min(best, tb);
    for (const p of sol) {
      if (p.h <= 1.6) continue;
      let t0 = 0, t1 = best, ok = true;
      for (const [o, d, lo, hi] of [[x, dx, p.minX, p.maxX], [z, dz, p.minZ, p.maxZ]]) {
        if (Math.abs(d) < 1e-12) { if (o < lo || o > hi) { ok = false; break; } continue; }
        let a = (lo - o) / d, b = (hi - o) / d; if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) { ok = false; break; }
      }
      if (ok && t0 < best) best = t0;
    }
    return best;
  }
  /** Cells (1 m) that cannot be walked to from the biggest open area: [[x, z]]. */
  pockets() {
    const all = this.walkable(1), key = (x, z) => x + ',' + z, aset = new Set(all.map(([x, z]) => key(x, z))), seen = new Set(), comps = [];
    for (const [x, z] of all) { if (seen.has(key(x, z))) continue; const q = [[x, z]], comp = []; seen.add(key(x, z)); while (q.length) { const [a, b] = q.pop(); comp.push([a, b]); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = key(a + dx, b + dz); if (aset.has(k) && !seen.has(k)) { seen.add(k); q.push([a + dx, b + dz]); } } } comps.push(comp); }
    comps.sort((a, b) => b.length - a.length);
    return comps.slice(1).flat();
  }
  /** Take away the objects that walled a pocket in (a few passes). */
  openPockets() {
    for (let k = 0; k < 6; k++) {
      const pk = this.pockets(); if (!pk.length) return 0;
      let removed = 0;
      for (const o of [...(this.placed || [])]) {
        if (pk.some(([x, z]) => x > o.box.minX - 2.4 && x < o.box.maxX + 2.4 && z > o.box.minZ - 2.4 && z < o.box.maxZ + 2.4)) { this.P = this.P.filter((p) => !o.made.includes(p)); this.placed.splice(this.placed.indexOf(o), 1); this.objs--; removed++; }
      }
      if (!removed) return pk.length;
    }
    return this.pockets().length;
  }
  /** Add cover until every spot has some within COVER_R and no line is longer than SIGHT_MAX. kinds: object kinds to use, in a loop. */
  dress(kinds, base = 12) {
    const R = this.R, S = this.size;
    // 1. a loose scatter over the open ground
    for (let tries = 0; tries < 4000; tries++) {
      const x = (R() * 2 - 1) * (S - 4), z = (R() * 2 - 1) * (S - 4);
      const near = this.P.some((p) => !p.roof && x > p.minX - base && x < p.maxX + base && z > p.minZ - base && z < p.maxZ + base && p.h >= 1 && (p.maxX - p.minX < 8 || p.maxZ - p.minZ < 8) && (p.maxX - p.minX) * (p.maxZ - p.minZ) < 60);
      if (near) continue;
      this.object(Math.round(x * 2) / 2, Math.round(z * 2) / 2, kinds[Math.floor(R() * kinds.length)]);
    }
    // 2. holes in the cover, then long sight lines
    for (let round = 0; round < 80; round++) {
      let changed = 0;
      const sol = this.solids(), pts = this.walkable(3);
      const holes = pts.filter(([x, z]) => this.coverDist(x, z, sol) > COVER_R).sort(() => R() - 0.5);
      for (const [x, z] of holes.slice(0, 40)) { for (const [ox, oz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [4, 4], [-4, 4], [4, -4], [-4, -4]]) { if (this.object(x + ox, z + oz, kinds[Math.floor(R() * kinds.length)], 2.3)) { changed++; break; } } }
      const sol2 = this.solids(), long = [];
      for (const [x, z] of this.walkable(3)) if (this.coverDist(x, z, sol2) >= 2 || this.coverDist(x, z, sol2) === Infinity) for (let a = 0; a < 40; a++) { const th = (a / 40) * Math.PI * 2, dx = Math.cos(th), dz = Math.sin(th); const L = this.ray(x, z, dx, dz, SIGHT_MAX + 30, sol2); if (L > SIGHT_MAX) long.push([L, x, z, dx, dz]); }
      long.sort((p, q) => q[0] - p[0]);
      const blockers = kinds.filter((k) => BLOCK.includes(k)), pool = blockers.length ? blockers : ['tall', 'shed', 'pillar'];
      for (const [L, x, z, dx, dz] of long.slice(0, 80)) {
        const t0 = Math.min(L * 0.5, SIGHT_MAX * 0.6);
        let placed = false;
        const tts = [], offs = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5], fine = []; for (let o = 0.5; o <= 6; o += 0.5) fine.push(o, -o);
        for (let tt = 6; tt <= L - 3; tt += 2) tts.push(tt);
        tts.sort((p, q) => Math.abs(p - t0) - Math.abs(q - t0));
        for (const touch of [false, true]) for (const tt of tts) { if (placed) break; for (const off of offs) { if (placed) break; const px = Math.round((x + dx * tt - dz * off) * 2) / 2, pz = Math.round((z + dz * tt + dx * off) * 2) / 2; const k = pool[Math.floor(R() * pool.length)]; if (touch) { for (const o of ['x', 'z']) { this.ori = o; placed = placed || this.object(px, pz, k, 2.2, true); } this.ori = null; } else placed = this.object(px, pz, k, 2.6, false); } }
        if (placed) changed++;
      }
      if (process.env.DBG && !changed) console.log(long.slice(0, 8).map((l) => l.map((v) => +v.toFixed(1)).join(' ')).join('\n'));
      const pk = this.openPockets();
      if (process.env.DBG) console.log('round', round, 'holes', holes.length, 'long', long.length, 'max', long[0] && long[0][0].toFixed(0), 'changed', changed, 'pockets', pk, 'objs', this.objs);
      if (!changed) break;
    }
  }
  /** Spawn points: farthest-point choice over ground cells with cover near and room around, all joined to the middle by open ground. */
  spawns(count = SPAWNS) {
    const sol = this.solids(), S = this.size, step = 2;
    const pts = this.walkable(step).filter(([x, z]) => Math.abs(x) < S - 4 && Math.abs(z) < S - 4 && !sol.some((p) => x > p.minX - 1.6 && x < p.maxX + 1.6 && z > p.minZ - 1.6 && z < p.maxZ + 1.6) && !this.P.some((p) => p.kind === 'walkway' && x > p.minX - 1 && x < p.maxX + 1 && z > p.minZ - 1 && z < p.maxZ + 1) && this.coverDist(x, z, sol) < 7);
    // keep only the ground connected to the biggest open area (flood fill over all the ground that can be walked)
    const key = (x, z) => x + ',' + z, all = this.walkable(step), aset = new Set(all.map(([x, z]) => key(x, z)));
    const seen = new Set(), comps = [];
    for (const [x, z] of all) { if (seen.has(key(x, z))) continue; const q = [[x, z]], comp = new Set(); seen.add(key(x, z)); while (q.length) { const [a, b] = q.pop(); comp.add(key(a, b)); for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) { const k = key(a + dx, b + dz); if (aset.has(k) && !seen.has(k)) { seen.add(k); q.push([a + dx, b + dz]); } } } comps.push(comp); }
    comps.sort((a, b) => b.size - a.size);
    if (process.env.DBG) console.log('ground comps', comps.slice(0, 5).map((c) => c.size), 'of', all.length);
    const cand = pts.filter(([x, z]) => comps[0].has(key(x, z))), R = this.R;
    const out = [cand.reduce((b, c) => (Math.hypot(c[0], c[1]) < Math.hypot(b[0], b[1]) ? c : b))];
    const dmin = cand.map((c) => Math.hypot(c[0] - out[0][0], c[1] - out[0][1]));
    while (out.length < count) {
      let bi = -1, bd = -1;
      cand.forEach((c, i) => { if (dmin[i] > bd) { bd = dmin[i]; bi = i; } });
      if (bd < 12.5) break;
      const c = cand[bi]; out.push(c);
      cand.forEach((q, i) => { const d = Math.hypot(q[0] - c[0], q[1] - c[1]); if (d < dmin[i]) dmin[i] = d; });
    }
    return out.map(([x, z]) => ({ x, z }));
  }
  ascii() {
    const S = this.size, n = S; const rows = [];
    for (let j = 0; j < n; j++) { let line = ''; for (let i = 0; i < n; i++) {
      const x = -S + i * 2 + 1, z = -S + j * 2 + 1; let ch = ' ';
      for (const p of this.P) if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) {
        const c = p.roof ? '.' : p.kind === 'ramp' ? 'r' : p.kind === 'walkway' ? 'D' : p.h >= 4 ? '#' : p.h >= 2 ? '=' : '-';
        const rank = '. -r=D#'.indexOf(c); if (rank > '. -r=D#'.indexOf(ch)) ch = c;
      }
      line += ch; } rows.push(line); }
    return rows.join('\n');
  }
}

// ======================================================================== Bazaar Square (size 64): a market town around a central plaza
function bazaar() {
  const M = new Plan(64, 7101);
  M.perimeter(2, 7);
  const CX = [[-62, -43], [-34, -20], [-11, 11], [20, 34], [43, 62]], CZ = CX;
  const cell = (i, j) => [CX[i][0], CX[i][1], CZ[j][0], CZ[j][1]];
  // north row
  M.block(...cell(0, 0), 7);
  M.hall(...cell(1, 0), 6, { tx: [-27] });
  M.hall(...cell(2, 0), 9, { tx: [0], tw: 6 }); // the palace with a grand arch
  // north-east site (open square): terrace and a well
  M.block(20, 34, -62, -52, 6); // a wall of shops on its north edge
  M.deck(46, 60, -60, -50, 's');
  M.block(34, 40, -34, -30, 4);
  // second row
  M.hall(...cell(0, 1), 6, { tz: [-27] });
  M.block(...cell(1, 1), 8);
  M.hall(...cell(2, 1), 6, { tx: [-6, 6], tw: 4 });
  // middle row: bridge platforms flank the plaza, long walls on the edges
  M.hall(...cell(0, 2), 7, { tz: [0], tw: 5 });
  M.block(-34, -20, -11, -4, 5); M.block(-34, -20, 4, 11, 5);
  M.deck(-34, -22, -4, 4, 'e', 0); // (the gap between the two shops is a stage reached from the south)
  M.deck(22, 32, -7, 7, 'n', 27); M.add(25, 29, 7, 7 + RAMP_LEN, RAMP_H, 'ramp', { ramp: 'nz', y0: 0 });
  M.hall(...cell(4, 2), 8, { tz: [0], tw: 5 });
  // south-west courtyard (site B)
  M.court(-62, -20, 20, 62, 5, [{ side: 'n', c: -50, w: 7 }, { side: 'n', c: -30, w: 6 }, { side: 'e', c: 36, w: 7 }, { side: 'e', c: 54, w: 5 }], 3, 'ne');
  M.deck(-60, -48, 50, 60, 'n');
  M.block(-40, -34, 38, 44, 3.6);
  // south row
  M.hall(...cell(2, 3), 6, { tx: [0], tw: 4 });
  M.block(...cell(3, 3), 7);
  M.block(...cell(4, 3), 6);
  M.hall(...cell(2, 4), 8, { tx: [0], tw: 4 });
  M.block(...cell(3, 4), 6);
  M.hall(...cell(4, 4), 7, { tz: [52], tw: 4 });
  // the plaza: fountain, stalls
  M.low(-3, 3, -3, 3, 1.1); M.block(-1, 1, -1, 1, 3.4);
  for (const [x, z] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) M.block(x - 2.5, x + 2.5, z - 1, z + 1, 2.4);
  M.dress(['cluster', 'cluster', 'cluster', 'stack', 'wall', 'tall', 'pillar', 'shed', 'crates'], 15);
  return M;
}

// ======================================================================== Cobble Row (size 60): narrow streets, a winding banana road, a village square
function village() {
  const M = new Plan(60, 4242);
  M.perimeter(5, 6);
  const C = (i) => -47.5 + 19 * i, R = M.R, S = 6.5; // a 6 x 6 lattice of 13 m houses with 6 m streets between them
  const plaza = new Set(['2,2', '3,2', '2,3', '3,3']);
  const banana = [[0, 5], [1, 5], [1, 4], [2, 4]]; // the road that bends in from the south-west corner: its cells hold half-size houses on alternate sides
  const yardNE = new Set(['4,0', '5,0', '4,1', '5,1']), yardSE = new Set(['4,4', '5,4', '4,5', '5,5']);
  const arches = { '1,2': { tz: [C(2)], tw: 5 }, '4,3': { tx: [C(4)], tw: 5 }, '2,0': { tx: [C(2)], tw: 5 }, '3,5': { tz: [C(5)], tw: 5 } };
  const bk = new Map(banana.map(([i, j], n) => [i + ',' + j, n]));
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const k = i + ',' + j, cx = C(i), cz = C(j), h = 5 + Math.floor(R() * 4);
    if (plaza.has(k) || yardNE.has(k) || yardSE.has(k)) continue;
    if (bk.has(k)) {
      const n = bk.get(k), nxt = banana[n + 1] || [i + 1, j], horiz = nxt[1] === j, side = n % 2 ? 1 : -1;
      if (horiz) M.block(cx - S, cx + S, cz + side * 3 - 3.5, cz + side * 3 + 3.5, h); else M.block(cx + side * 3 - 3.5, cx + side * 3 + 3.5, cz - S, cz + S, h);
      continue;
    }
    if (arches[k]) { M.hall(cx - S, cx + S, cz - S, cz + S, 7, arches[k]); continue; }
    const jx = Math.round((R() - 0.5) * 2), jz = Math.round((R() - 0.5) * 2), tall = R() < 0.25;
    M.block(cx - S + jx, cx + S + jx, cz - S + jz, cz + S + jz, tall ? 8 : h);
  }
  // two walled yards (the church yard in the north-east, the mill yard in the south-east), each with three gates
  M.court(C(4) - S, C(5) + S, C(0) - S, C(1) + S, 6, [{ side: 'w', c: C(0), w: 6 }, { side: 's', c: C(4) + 2, w: 6 }, { side: 's', c: C(5) + 2, w: 5 }], 2.5, 'nsw');
  M.court(C(4) - S, C(5) + S, C(4) - S, C(5) + S, 6, [{ side: 'n', c: C(4), w: 6 }, { side: 'n', c: C(5) + 2, w: 5 }, { side: 'w', c: C(5), w: 6 }], 2.5, 'nsw');
  M.deck(C(5) - 7, C(5) + 4, C(0) + 1, C(0) + 9, 's', C(5) - 1); // the church porch
  M.deck(C(4) - 4, C(4) + 6, C(5) - 4, C(5) + 4, 'n', C(4)); // the mill loft
  M.deck(C(0) - 5, C(0) + 5, C(2) - 3, C(2) + 5, 'e', C(2) + 1); // a balcony over the banana road
  // the village square: a well and market stalls
  M.low(-3, 3, -3, 3, 1.1); M.block(-1, 1, -1, 1, 3.2);
  for (const [x, z] of [[-9, -9], [9, 9], [-9, 9], [9, -9]]) M.block(x - 2.5, x + 2.5, z - 1, z + 1, 2.4);
  M.dress(['cluster', 'cluster', 'stack', 'wall', 'tall', 'pillar', 'shed', 'crates'], 13);
  return M;
}

// ======================================================================== Harbor Yard (size 72): container stacks, warehouses and a quay with cranes
function harbor() {
  const M = new Plan(72, 9090);
  M.perimeter(2, 8);
  const R = M.R;
  // warehouses with forklift doors
  M.hall(-68, -42, -34, -12, 9, { tz: [-23], tw: 8 });
  M.hall(38, 68, -68, -44, 9, { tx: [52], tw: 8 });
  M.hall(44, 68, 6, 26, 8, { tz: [16], tw: 7 });
  // fuel tanks
  for (const [x, z] of [[-60, -58], [-46, -58], [-60, -44], [-46, -46]]) M.block(x - 5, x + 5, z - 5, z + 5, 6);
  // control tower with a deck beside it
  M.block(14, 22, -4, 4, 11); M.deck(24, 36, -4, 4, 'e'); M.low(26, 28, 0, 2, 1);
  // container blocks: stacks of two rows with aisles
  const yard = (x0, x1, z0, z1) => {
    for (let z = z0; z + 5 <= z1; z += 9) {
      let x = x0 + Math.floor(R() * 3) * 2;
      while (x + 12 <= x1) {
        const len = R() < 0.5 ? 12 : 18; if (x + len > x1) break;
        const h = R() < 0.55 ? 2.6 : 5.2;
        M.block(x, x + len, z, z + 5, h);
        x += len + 5;
      }
    }
  };
  yard(-36, -6, -50, -6); yard(10, 36, -40, -10); yard(-38, -8, 6, 36); yard(10, 38, 12, 40);
  M.deck(-4, 8, 14, 22, 'w'); // an overlook deck by the quay road
  // quay: ship hull and three gantry cranes (legs and a beam you walk under)
  M.block(-36, 34, 62, 70, 8);
  for (const x of [-40, -6, 28]) { M.block(x - 8, x - 5, 52, 55, 14); M.block(x + 5, x + 8, 52, 55, 14); M.add(x - 8, x + 8, 52, 55, 14, 'walkway', { y0: 12, roof: true }); }
  M.dress(['container', 'container', 'container', 'container', 'cluster', 'shed', 'stack'], 17);
  return M;
}
export const LAYOUTS = { bazaar, village, harbor };
const MAIN = fileURLToPath(import.meta.url) === process.argv[1];

const NAMES = { bazaar: 'BAZAAR', village: 'VILLAGE', harbor: 'HARBOR' };
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(2)));
function write() {
  let out = '// Pieces and spawn points of the big free-for-all maps, laid out by scripts/gen-ffa-maps.mjs (run it again to redo the layouts). They are plain editor\n// pieces: change them in the map editor like any other map.\n';
  for (const id of Object.keys(LAYOUTS)) {
    const M = LAYOUTS[id](), sp = M.spawns();
    const name = NAMES[id];
    out += `export const ${name}_SIZE = ${M.size};\n`;
    out += `export const ${name}_SPAWNS = [${sp.map((s) => `{ x: ${fmt(s.x)}, z: ${fmt(s.z)} }`).join(', ')}];\n`;
    out += `export const ${name}_PIECES = [\n${M.P.map((p) => `  { minX: ${fmt(p.minX)}, maxX: ${fmt(p.maxX)}, minZ: ${fmt(p.minZ)}, maxZ: ${fmt(p.maxZ)}, h: ${fmt(p.h)}, kind: '${p.kind}'${p.y0 !== undefined ? `, y0: ${fmt(p.y0)}` : ''}${p.ramp ? `, ramp: '${p.ramp}'` : ''}${p.roof ? ', roof: true' : ''} },`).join('\n')}\n];\n`;
    console.log(`${id}: ${M.P.length} pieces, ${sp.length} spawns`);
  }
  fs.writeFileSync(OUT, out);
}
if (!MAIN) { /* imported by a tool */ } else if (process.argv[2] === '--ascii') { const M = LAYOUTS[process.argv[3]](); console.log(M.ascii()); console.log(M.P.length, 'pieces', M.objs, 'objects', M.spawns().length, 'spawns'); } else write();
