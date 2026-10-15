// Gates: map pieces that open (and are solid until they do). Pure data + maths, shared by the sim, the nav grid, the renderer and the map editor.
// A gate is an ordinary box in the map's `walls` (kind 'gate') with `gate: { open, dur, dir }`:
//   open  seconds after the round goes live that it starts to open (0 = right away),
//   dur   seconds it takes to open,
//   dir   'up' (rises into its lintel), 'down' (sinks into the floor) or 'px' | 'nx' | 'pz' | 'nz' (slides that way into the wall beside it).
// The clock is the room's gate clock: it starts at 0 when a round goes live and is -1 (closed) in the countdown and between rounds. Every player and
// every machine derives the box from that one number, so the server, the browser's prediction, replays and the bots always agree.
export const GATE_DIRS = ['up', 'down', 'px', 'nx', 'pz', 'nz'];
export const GATE_OPEN_MAX = 60, GATE_DUR_MIN = 0.5, GATE_DUR_MAX = 10, GATE_LINTEL = 0.4, GATE_MIN_H = 2.4;
export const DEFAULT_GATE = { open: 3, dur: 2.5, dir: 'up' };
const r2 = (v) => Math.round(v * 100) / 100;

/** Any input -> a valid gate setting. */
export function cleanGate(g) {
  const o = g && typeof g === 'object' ? g : {};
  const open = Number.isFinite(+o.open) ? Math.min(GATE_OPEN_MAX, Math.max(0, +o.open)) : DEFAULT_GATE.open;
  const dur = Number.isFinite(+o.dur) ? Math.min(GATE_DUR_MAX, Math.max(GATE_DUR_MIN, +o.dur)) : DEFAULT_GATE.dur;
  return { open: r2(open), dur: r2(dur), dir: GATE_DIRS.includes(o.dir) ? o.dir : DEFAULT_GATE.dir };
}

/** How far open a gate is at gate clock `t` (0 closed .. 1 open), eased. */
export function gateFrac(g, t) {
  if (!(t >= 0)) return 0;
  const s = Math.min(1, Math.max(0, (t - g.open) / g.dur));
  return s * s * (3 - 2 * s);
}
/** The gate clock at which every gate of the list is fully open. */
export const gateDoneAt = (gates) => gates.reduce((a, g) => Math.max(a, g.open + g.dur), 0);

/**
 * The box a gate occupies at openness f: { minX, maxX, minZ, maxZ, y0, h, off }. `off` = fully open and out of the way (a sliding or sinking gate leaves
 * nothing; a rising one keeps its lintel above head height, so it is never off).
 */
export function gateBox(b, g, f) {
  const out = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, y0: 0, h: b.h, off: false };
  if (f <= 0) return out;
  switch (g.dir) {
    case 'up': out.y0 = f * (b.h - GATE_LINTEL); break; // the lintel stays: a walkway whose underside rises
    case 'down': if (f >= 1) out.off = true; else out.h = b.h * (1 - f); break;
    case 'px': if (f >= 1) out.off = true; else out.minX = b.minX + f * (b.maxX - b.minX); break;
    case 'nx': if (f >= 1) out.off = true; else out.maxX = b.maxX - f * (b.maxX - b.minX); break;
    case 'pz': if (f >= 1) out.off = true; else out.minZ = b.minZ + f * (b.maxZ - b.minZ); break;
    default: if (f >= 1) out.off = true; else out.maxZ = b.maxZ - f * (b.maxZ - b.minZ);
  }
  return out;
}

/** The flipped direction of a gate under the 180 degree twin of a point-symmetric map. */
export const FLIP_GATE = { up: 'up', down: 'down', px: 'nx', nx: 'px', pz: 'nz', nz: 'pz' };
