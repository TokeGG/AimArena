// Visuals of the 18 skills: cast (muzzle burst, trail, screen flash), impact / zones (rings, decals, particles), auras on the
// players they affect. Everything is drawn with the pooled particles of firefx.js; nothing is allocated per frame. The numbers
// (intensity, size, colour per skill) can be tuned in the dev panel (Animations > Effects) and are saved with the animation numbers.
import * as THREE from 'three';
import { streak } from './godshots.js';
import { SIGN, sign, dome, ice, chain, eye } from './powerfx.js';
import { fx, spawn, spawnFlame, addFire, removeFire, M, CLOUDS } from './firefx.js';

import { VFX_COLOR, VFX_IDS, VFX_BOUNDS, VFX_GLOBAL, VFX_INFO } from './vfxdata.js';
export { VFX_COLOR, VFX_IDS, VFX_BOUNDS, VFX_GLOBAL, VFX_INFO };

let tune = {}; // { skill: { i, s, c: '#rrggbb' }, _: { flash, aura } } from the saved animation numbers
export function setVfx(v) { tune = v && typeof v === 'object' ? v : {}; }
const iOf = (id) => { const t = tune[id]; return t && typeof t.i === 'number' ? t.i : 1; };
const sOf = (id) => { const t = tune[id]; return t && typeof t.s === 'number' ? t.s : 1; };
const cOf = (id) => { const t = tune[id]; return parseInt(((t && typeof t.c === 'string' ? t.c : VFX_COLOR[id]) || '#ffffff').slice(1), 16); };
const gOf = (k) => { const t = tune._; return t && typeof t[k] === 'number' ? t[k] : 1; };
export const skillColor = (id) => cOf(id);
export const skillCss = (id) => '#' + cOf(id).toString(16).padStart(6, '0');
const cnt = (id, n) => Math.min(60, Math.round(n * iOf(id) * fx.dens));
const alp = (id, a) => Math.min(1, a * (0.55 + 0.45 * Math.min(2, iOf(id))));
const rnd = Math.random, TAU = Math.PI * 2;
const lerpC = (a, b, t) => { const m = (sh) => Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * t); return (m(16) << 16) | (m(8) << 8) | m(0); };

// ------------------------------------------------------------------ primitives
function spark(x, y, z, vx, vy, vz, life, size, col, a, grav = 0, sharp = 1.6) {
  const i = spawn(false, M.GLOW, x, y, z, vx, vy, vz, life, size, size * 0.3, col, a); if (i < 0) return -1;
  fx.add.prm[i] = sharp; fx.add.grav[i] = grav; fx.add.fi[i] = 0.03; return i;
}
function puff(x, y, z, vx, vy, vz, life, s0, s1, col, a) {
  const i = spawn(true, M.SMOKE, x, y, z, vx, vy, vz, life, s0, s1, col, a); if (i < 0) return -1;
  fx.smoke.fi[i] = 0.18; fx.smoke.drag[i] = 0.6; fx.smoke.rotv[i] = (rnd() - 0.5) * 0.6; return i;
}
function gring(x, y, z, col, R, life, a = 0.8, w = 0.1) { const i = spawn(false, M.GROUND_RING, x, y + 0.05, z, 0, 0, 0, life, 0.4, R * 2, col, a); if (i >= 0) { fx.add.prm[i] = w; fx.add.fi[i] = 0.02; } return i; }
function vring(x, y, z, col, R, life, a = 0.8, w = 0.08, from = 0.3) { const i = spawn(false, M.RING, x, y, z, 0, 0, 0, life, from, R * 2, col, a); if (i >= 0) { fx.add.prm[i] = w; fx.add.fi[i] = 0.02; } return i; }
function gdisc(x, y, z, col, R, life, a = 0.4, rim = 1, s0 = R * 2) { const i = spawn(false, M.GROUND_DISC, x, y + 0.04, z, 0, 0, 0, life, s0, R * 2, col, a); if (i >= 0) { fx.add.prm[i] = rim; fx.add.fi[i] = 0.05; } return i; }
function glow(x, y, z, col, size, life, a, s1 = size * 0.4, sharp = 2) { const i = spawn(false, M.GLOW, x, y, z, 0, 0, 0, life, size, s1, col, a); if (i >= 0) { fx.add.prm[i] = sharp; fx.add.fi[i] = 0.02; } return i; }
function plus(x, y, z, vx, vy, vz, life, size, col, a, grav = 0) { const i = spawn(false, M.PLUS, x, y, z, vx, vy, vz, life, size, size * 0.5, col, a); if (i >= 0) { fx.add.grav[i] = grav; fx.add.rotv[i] = (rnd() - 0.5) * 3; fx.add.fi[i] = 0.1; } return i; }
function shard(x, y, z, vx, vy, vz, life, size, col, a, grav = 6) { const i = spawn(false, M.SHARD, x, y, z, vx, vy, vz, life, size, size * 0.5, col, a); if (i >= 0) { fx.add.asp[i] = 2.2; fx.add.grav[i] = grav; fx.add.rot[i] = rnd() * TAU; fx.add.rotv[i] = (rnd() - 0.5) * 8; fx.add.fi[i] = 0.02; } return i; }
function column(x, y, z, col, w, h, life, a) { const i = spawn(false, M.GLOW, x, y + h * 0.5, z, 0, 0, 0, life, w, w * 0.5, col, a); if (i >= 0) { fx.add.asp[i] = h / w; fx.add.prm[i] = 1.3; fx.add.fi[i] = 0.1; } return i; }
function burst(id, x, y, z, n, speed, up, size, life, grav = 4) {
  const col = cOf(id), s = sOf(id), k = cnt(id, n);
  for (let j = 0; j < k; j++) { const a = rnd() * TAU, sp = speed * s * (0.4 + rnd() * 0.8); spark(x, y, z, Math.cos(a) * sp, up * (0.3 + rnd()), Math.sin(a) * sp, life * (0.6 + rnd() * 0.6), size * s * (0.6 + rnd() * 0.8), rnd() < 0.3 ? lerpC(col, 0xffffff, 0.6) : col, alp(id, 0.95), grav); }
}
/** A chain of glows from a to b that lights up from the start and fades: the shot of a skill. */
function trail(id, ax, ay, az, bx, by, bz, width, life, a) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz); if (len < 0.2) return;
  const col = cOf(id), n = Math.max(2, Math.min(fx.reduced ? 8 : 26, Math.round(len / 1.1)));
  for (let j = 0; j <= n; j++) {
    const t = j / n, i = spawn(false, M.GLOW, ax + dx * t, ay + dy * t, az + dz * t, 0, 0, 0, life, width * (0.7 + 0.3 * t), width * 0.3, j % 3 === 0 ? lerpC(col, 0xffffff, 0.55) : col, a);
    if (i >= 0) { fx.add.age[i] = -t * 0.06; fx.add.prm[i] = 1.5; fx.add.fi[i] = 0.05; fx.add.vy[i] = 0.2; }
  }
}
// screen-space flash on the edges (self casts)
let flashEl = null, flashT = 0;
export function initSkillFx() {
  if (flashEl || typeof document === 'undefined') return;
  flashEl = document.createElement('div');
  flashEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;z-index:3;';
  const host = document.getElementById('flash');
  if (host && host.parentNode) host.parentNode.insertBefore(flashEl, host); else document.body.appendChild(flashEl);
}
function screenFlash(id, strength) {
  if (!flashEl || fx.reduced) return;
  const a = Math.min(0.75, strength * gOf('flash') * Math.min(1.5, iOf(id)));
  if (a < 0.02) return;
  const hex = skillCss(id);
  flashEl.style.transition = 'none'; flashEl.style.opacity = String(a);
  flashEl.style.background = `radial-gradient(ellipse at center, transparent 52%, ${hex}55 78%, ${hex}cc 100%)`;
  void flashEl.offsetWidth;
  flashEl.style.transition = 'opacity .5s ease-out'; flashEl.style.opacity = '0';
}

/** A simple expanding ring (the old ring() of main.js, now pooled). vertical rings rise. */
export function ringFx(x, y, z, color, maxR, dur, vertical = false) {
  if (fx.reduced && maxR > 4) maxR = 4;
  if (vertical) { const i = vring(x, y + 0.05, z, color, maxR, dur, 0.7, 0.08); if (i >= 0) fx.add.vy[i] = 1.8 / dur; } else gring(x, y, z, color, maxR, dur, 0.8);
}

// ------------------------------------------------------------------ casting
const near = (cam, x, z, r) => Math.hypot(x - cam.x, z - cam.z) < r;
/** What the bolt of each aimed power is made of (the ribbon styles of godshots.js: 0 lightning, 1 water, 2 light, 3 fire, 4 soul fire, 5 moonlight). */
const BOLT = { firepool: 3, shockwave: 2, slowtrap: 1, gravity: 4, polymorph: 5, smoke: 4, decoy: 5, mark: 2 };
/** The shot of an aimed power on its way: a ribbon in the power's colour. The grapple throws its chain instead (startRope). */
export function skillTrail(id, ox, oy, oz, ex, ey, ez, mine) {
  const s = sOf(id), col = cOf(id), st = BOLT[id]; if (st === undefined) return;
  streak(st, col, [ox, oy, oz], [ex, ey, ez], { width: 1.5 * s, gain: alp(id, 1.25), amp: 0.12, thin: 1 });
  if (!mine) glow(ox, oy, oz, lerpC(col, 0xffffff, 0.4), 0.7 * s, 0.16, alp(id, 0.8), 0.15);
  burst(id, ex, ey, ez, 7, 2.2, 1.2, 0.07, 0.35, 5); glow(ex, ey, ez, lerpC(col, 0xffffff, 0.35), 0.8 * s, 0.22, alp(id, 0.85), 0.1);
}
/** Sand and stones thrown up from the ground. */
function rubble(id, x, y, z, r, n, up) {
  for (let j = 0, m = cnt(id, n); j < m; j++) { const t = rnd() * TAU, sp = 0.8 + rnd() * 2.4; solid(M.STONE, x + Math.cos(t) * r * rnd(), y + 0.08, z + Math.sin(t) * r * rnd(), Math.cos(t) * sp, up * (0.5 + rnd()), Math.sin(t) * sp, 0.55 + rnd() * 0.4, 0.05 + rnd() * 0.09, [0x7d674a, 0x5e4c37, 0x9a8260][j % 3], 13); }
  for (let j = 0, m = cnt(id, Math.ceil(n / 2)); j < m; j++) { const t = rnd() * TAU; puff(x + Math.cos(t) * r * 0.6, y + 0.15, z + Math.sin(t) * r * 0.6, Math.cos(t) * 2.4, 0.5 + rnd() * 0.5, Math.sin(t) * 2.4, 0.8 + rnd() * 0.4, 0.4, 1.4, 0x8d7657, alp(id, 0.26)); }
}
/** A skill cast or landing, from the 'spell' event. mine = cast by you. */
export function skillSpell(ev, mine, cam) {
  const id = ev.s, s = sOf(id), col = cOf(id), a = (v) => alp(id, v), x = ev.x, y = ev.y || 0, z = ev.z;
  const far = ev.tx !== undefined ? !near(cam, ev.tx, ev.tz, 90) : !near(cam, x, z, 90);
  if (far) return;
  switch (id) {
    case 'dash': { // Hermes: a kick of sand and a few feathers off his sandals; the streaks behind the runner are drawn while they run (playerAura)
      sign(SIGN.SHOCK, x, y, z, 1.1 * s, 0.4, col, a(0.6)); feathers(id, x, y + 0.25, z, 7, 1.6);
      for (let j = 0, m = cnt(id, 4); j < m; j++) { const t = rnd() * TAU; puff(x, y + 0.15, z, Math.cos(t) * 1.6, 0.4, Math.sin(t) * 1.6, 0.6, 0.3, 0.9, 0x8d7657, a(0.25)); }
      if (mine) screenFlash(id, 0.2);
      break;
    }
    case 'shield': { sign(SIGN.KEY, x, y, z, 1.9 * s, 0.7, 0xffd070, a(0.9)); burst(id, x, y + 0.9, z, 10, 2.2, 0.6, 0.07, 0.45, 0); if (mine) screenFlash(id, 0.3); break; }
    case 'heal': { // a laurel wreath closes round the feet and its leaves go up
      sign(SIGN.WREATH, x, y, z, 1.25 * s, 1.5, col, a(1)); column(x, y, z, 0xffe9a0, 1.1 * s, 2.3 * s, 0.8, a(0.2));
      for (let j = 0, m = cnt(id, 14); j < m; j++) { const t = rnd() * TAU, r = 0.35 + rnd() * 0.45, i = solid(M.LEAF, x + Math.cos(t) * r, y + 0.1 + rnd() * 0.5, z + Math.sin(t) * r, -Math.sin(t) * 0.7, 0.9 + rnd() * 1.1, Math.cos(t) * 0.7, 1 + rnd() * 0.5, (0.11 + rnd() * 0.08) * s, LAUREL[j % 4], 0); if (i >= 0) fx.smoke.age[i] = -rnd() * 0.35; }
      for (let j = 0, m = cnt(id, 8); j < m; j++) { const t = rnd() * TAU, i = spark(x + Math.cos(t) * 0.5, y + 0.2 + rnd(), z + Math.sin(t) * 0.5, 0, 0.8 + rnd() * 0.8, 0, 1, 0.07 * s, 0xffe9a0, a(0.9)); if (i >= 0) fx.add.age[i] = -rnd() * 0.3; }
      if (mine) screenFlash(id, 0.28);
      break;
    }
    case 'shockwave': {
      if (!mine && ev.ox !== undefined) skillTrail(id, ev.ox, ev.oy - 0.25, ev.oz, ev.ex, ev.ey, ev.ez, false);
      const ix = ev.ex, iz = ev.ez, gy = Math.max(0, ev.ey - 0.9); sign(SIGN.SHOCK, ix, gy, iz, 2.3 * s, 0.6, col, a(1.1)); dome(ix, gy, iz, 1.7 * s, 0.35, col, a(0.7)); rubble(id, ix, gy, iz, 0.9, 12, 4);
      break;
    }
    case 'pushback': { // the breath of the winds: a dome tears open, the ground is swept bare
      const R = ev.r || 6; sign(SIGN.SHOCK, x, y, z, R * s, 0.75, col, a(1.1)); dome(x, y, z, R * 0.92 * s, 0.5, col, a(0.9)); rubble(id, x, y, z, R * 0.5, 16, 3);
      for (let j = 0, m = cnt(id, 10); j < m; j++) { const t = (j / Math.max(1, m)) * TAU + rnd() * 0.3; streak(2, col, [x + Math.cos(t) * 0.7, y + 0.5 + rnd(), z + Math.sin(t) * 0.7], [x + Math.cos(t + 0.25) * R * 0.95, y + 0.4 + rnd() * 1.2, z + Math.sin(t + 0.25) * R * 0.95], { width: 0.8, gain: a(0.5), life: 0.8 }); }
      break;
    }
    case 'bind': { sign(SIGN.THORN, x, y, z, 1.3 * s, 0.8, col, a(0.9)); leaves(id, x, y + 0.9, z, 8, IVY); break; }
    case 'firepool': {
      const R = ev.r || 4, gx = ev.tx, gz = ev.tz;
      sign(SIGN.SHOCK, gx, 0, gz, (R + 0.8) * s, 0.55, col, a(1)); glow(gx, 0.6, gz, 0xffb050, 3.2 * s, 0.35, a(0.8), 1); rubble(id, gx, 0, gz, R * 0.5, 10, 5);
      for (let j = 0, m = cnt(id, 8); j < m; j++) { const t = rnd() * TAU, r = rnd() * R * 0.7; spawnFlame(gx + Math.cos(t) * r, 0.05, gz + Math.sin(t) * r, 1.3 * s, 2.6 * s, 0.6 + rnd() * 0.3, a(0.9)); }
      burst(id, gx, 0.5, gz, 26, 4, 5, 0.09, 0.9, 7);
      break;
    }
    case 'nova': { // Boreas: the sand freezes and spikes of ice shoot up
      const R = ev.r || 6; sign(SIGN.FROST, x, y, z, R * s, 1.5, col, a(1)); ice(x, y, z, 0.9, R * 0.95 * s, fx.reduced ? 18 : 46, 0.95 * s, 1.15, col); dome(x, y, z, R * 0.8 * s, 0.4, 0xdff2ff, a(0.45));
      for (let j = 0, m = cnt(id, 14); j < m; j++) { const t = rnd() * TAU, r = rnd() * R; spark(x + Math.cos(t) * r, y + 0.2 + rnd(), z + Math.sin(t) * r, 0, 0.5 + rnd() * 0.6, 0, 1.1, 0.06 * s, 0xffffff, a(0.85)); }
      for (let j = 0, m = cnt(id, 6); j < m; j++) { const t = rnd() * TAU; puff(x + Math.cos(t), y + 0.2, z + Math.sin(t), Math.cos(t) * 3, 0.3, Math.sin(t) * 3, 1.2, 0.6, 2.2, 0xcfe4f4, a(0.2)); }
      if (mine) screenFlash(id, 0.2);
      break;
    }
    case 'barbed': { sign(SIGN.THORN, x, y, z, 1.3 * s, 0.9, col, a(1)); burst(id, x, y + 1.0, z, 8, 1.2, 0.8, 0.06, 0.6, 3); break; }
    case 'blink': { // gone in a flash of sun, back in another
      const fx0 = ev.fx !== undefined ? ev.fx : x, fz0 = ev.fz !== undefined ? ev.fz : z;
      for (const [px, pz, up] of [[fx0, fz0, 1], [x, z, 0]]) { sign(SIGN.SUN, px, y, pz, 1.35 * s, 0.65, col, a(1)); feathers(id, px, y + 0.9, pz, 6, 1.1); for (let j = 0, m = mine && !up ? 0 : cnt(id, 5); j < m; j++) { const t = (j / m) * TAU + rnd(), r = 0.2 + rnd() * 0.25; const p = [px + Math.cos(t) * r, y, pz + Math.sin(t) * r], q = [px + Math.cos(t) * r * 0.6, y + 1.9 + rnd() * 0.8, pz + Math.sin(t) * r * 0.6]; streak(2, col, up ? p : q, up ? q : p, { width: 1.1, gain: a(0.8), life: 1.1 }); } }
      if (!mine && Math.hypot(x - fx0, z - fz0) > 1) for (const h of [0.5, 1.0, 1.5]) streak(2, col, [fx0, y + h, fz0], [x, y + h, z], { width: 0.7, gain: a(0.45) });
      if (mine) screenFlash(id, 0.25);
      break;
    }
    case 'grapple': {
      startRope(ev.id, ev.ex, ev.ey, ev.ez);
      for (let j = 0, m = cnt(id, 9); j < m; j++) { const t = rnd() * TAU, i = spark(ev.ex, ev.ey, ev.ez, Math.cos(t) * 2.4, (rnd() - 0.2) * 2.6, Math.sin(t) * 2.4, 0.4, 0.05 * s, rnd() < 0.5 ? 0xffd9a0 : 0xffa040, a(0.95), 8); if (i >= 0) fx.add.age[i] = -0.07; }
      break;
    }
    case 'smoke': {
      const R = ev.r || 4;
      for (let j = 0, m = cnt(id, 12); j < m; j++) { const t = rnd() * TAU, r = rnd() * R * 0.5; puff(ev.tx + Math.cos(t) * r, 0.4 + rnd() * 0.8, ev.tz + Math.sin(t) * r, Math.cos(t) * 2.2, 0.7, Math.sin(t) * 2.2, 1.6, 0.8 * s, 2.4 * s, 0xaeb4bc, a(0.35)); }
      break;
    }
    case 'decoy': { // a figure of clay, called up out of the ground
      const dx = ev.tx !== undefined ? ev.tx : x, dz = ev.tz !== undefined ? ev.tz : z; sign(SIGN.SUN, dx, 0, dz, 1.3 * s, 0.75, col, a(1)); shards(id, dx, 0.2, dz, 9, 2.6);
      for (let j = 0, m = cnt(id, 5); j < m; j++) { const t = rnd() * TAU; puff(dx + Math.cos(t) * 0.3, 0.2, dz + Math.sin(t) * 0.3, Math.cos(t) * 0.8, 1.4, Math.sin(t) * 0.8, 0.8, 0.4, 1.2, 0xa8704a, a(0.3)); }
      break;
    }
    case 'slowtrap': { const R = ev.r || 2; sign(SIGN.KEY, ev.tx, 0, ev.tz, (R + 0.5) * s, 0.6, col, a(0.9)); break; }
    case 'gravity': { const R = ev.r || 6; sign(SIGN.KEY, ev.tx, 0, ev.tz, (R + 0.4) * s, 0.6, col, a(0.9)); glow(ev.tx, 1.0, ev.tz, col, 2.4 * s, 0.4, a(0.7), 0.4, 1.8); break; }
    case 'overcharge': { sign(SIGN.SUN, x, y, z, 1.4 * s, 0.6, col, a(1)); if (!mine) arcs(id, x, y, z, 7, 1.2); if (mine) screenFlash(id, 0.2); break; }
    case 'polymorph': { if (!mine && ev.ox !== undefined) skillTrail(id, ev.ox, ev.oy - 0.25, ev.oz, ev.ex, ev.ey, ev.ez, false); break; }
    default: break;
  }
}
/** A solid thing that is thrown up and falls: a leaf, a coin, a piece of marble. */
function solid(mode, x, y, z, vx, vy, vz, life, size, col, grav, drag = 0) {
  const i = spawn(true, mode, x, y, z, vx, vy, vz, life, size, size * 0.85, col, 1); if (i < 0) return -1;
  const L = fx.smoke; L.prm[i] = rnd(); L.grav[i] = grav; L.drag[i] = drag; L.rot[i] = rnd() * TAU; L.rotv[i] = (rnd() < 0.5 ? -1 : 1) * (2 + rnd() * 5); L.fi[i] = 0.02; L.fo[i] = 0.3; if (mode === M.LEAF) L.asp[i] = 1.5; return i;
}
/** Loose leaves flung out from a point. */
const IVY = [0x2f6b2a, 0x3f8a34, 0x24531f, 0x6a9a3e];
function leaves(id, x, y, z, n, cols) { for (let j = 0, m = cnt(id, n); j < m; j++) { const t = rnd() * TAU, sp = 0.8 + rnd() * 1.6; solid(M.LEAF, x, y + (rnd() - 0.5) * 0.8, z, Math.cos(t) * sp, 0.6 + rnd() * 1.4, Math.sin(t) * sp, 0.8 + rnd() * 0.5, 0.11 + rnd() * 0.08, cols[j % cols.length], 3.2, 0.8); } }
/** White feathers that drift down (Hermes helps you run and vanish). */
function feathers(id, x, y, z, n, sp) { for (let j = 0, m = cnt(id, n); j < m; j++) { const t = rnd() * TAU, i = solid(M.LEAF, x, y, z, Math.cos(t) * sp * rnd(), 0.8 + rnd() * 1.2, Math.sin(t) * sp * rnd(), 1 + rnd() * 0.5, 0.12 + rnd() * 0.08, [0xf6f2e8, 0xe6e0d2, 0xffffff][j % 3], 1.6, 1.4); if (i >= 0) fx.smoke.asp[i] = 2.2; } }
/** Broken pottery: red clay on one side, black glaze on the other. */
function shards(id, x, y, z, n, sp) { for (let j = 0, m = cnt(id, n); j < m; j++) { const t = rnd() * TAU, v = sp * (0.4 + rnd() * 0.8); solid(M.STONE, x, y + rnd() * 1.5, z, Math.cos(t) * v, 1 + rnd() * 3, Math.sin(t) * v, 0.8 + rnd() * 0.5, 0.09 + rnd() * 0.15, [0xc4622e, 0x1d1613, 0xd9783f, 0x9c4a22][j % 4], 11); } }
/** Sparks that jump from the ground to the body and over it. */
function arcs(id, x, y, z, n, h) { for (let j = 0, m = Math.min(n, Math.max(1, cnt(id, n))); j < m; j++) { const t = rnd() * TAU, u = t + (rnd() - 0.5) * 2, y0 = y + rnd() * h, y1 = y + rnd() * (h + 0.6); streak(0, cOf(id), [x + Math.cos(t) * 0.55, y0, z + Math.sin(t) * 0.55], [x + Math.cos(u) * 0.45, y1, z + Math.sin(u) * 0.45], { width: 0.55, gain: alp(id, 0.9), amp: 0.1, life: 0.5 }); } }
const LAUREL = [0x5f8a3a, 0x7da24a, 0x4a7336, 0xa8a84c], MARBLE = [0xe8e0d2, 0xcfc5b4, 0xb7ac9b, 0xf4efe6];
/** What everyone sees where a player falls: the winner's own pick (LOOK_PARTS.fx in sim.js). x, y, z = the feet; team = 0xrrggbb; bolt(from, to, colour) throws a thunderbolt (main.js). */
export function killSpell(id, x, y, z, team, bolt) {
  const n = (k) => Math.max(2, Math.round(k * fx.dens)), my = y + 0.95, around = (k, f) => { for (let j = 0, m = n(k); j < m; j++) { const t = (j / m) * TAU + rnd() * 0.5; f(Math.cos(t), Math.sin(t), rnd()); } };
  gring(x, y, z, team, 1.7, 0.45, 0.55, 0.08); // the winner's team, whatever the effect
  switch (id) {
    case 1: // Sparks: a burst out of the forge
      glow(x, my, z, 0xffb050, 2.4, 0.3, 0.9, 0.4); for (let j = 0; j < n(4); j++) spawnFlame(x + (rnd() - 0.5) * 0.7, y + 0.1, z + (rnd() - 0.5) * 0.7, 0.9, 1.7, 0.5 + rnd() * 0.35, 0.95);
      around(34, (c, s, r) => spark(x, my, z, c * (1 + r * 4), 2 + rnd() * 4.5, s * (1 + r * 4), 0.6 + rnd() * 0.8, 0.06 + r * 0.07, r < 0.3 ? 0xfff0c0 : r < 0.65 ? 0xffb040 : 0xff6a1e, 1, 8, 1.3)); break;
    case 2: // Shattered marble: the body breaks like a statue
      around(26, (c, s, r) => solid(M.STONE, x + c * 0.2, y + 0.3 + rnd() * 1.4, z + s * 0.2, c * (0.8 + r * 2.8), 1 + rnd() * 3.4, s * (0.8 + r * 2.8), 0.8 + rnd() * 0.5, 0.07 + r * r * 0.22, MARBLE[(r * 97 | 0) % 4], 11));
      around(9, (c, s, r) => puff(x + c * 0.2, y + 0.3 + r * 1.1, z + s * 0.2, c * 1.3, 0.35, s * 1.3, 0.9 + r * 0.5, 0.5, 1.5, 0xd6ccbc, 0.34)); glow(x, my, z, 0xfff4e0, 1.3, 0.12, 0.7, 0.4); break;
    case 3: // Blinding light
      glow(x, my, z, 0xfff3c8, 4.2, 0.4, 1, 0.6, 1.6); column(x, y, z, 0xffe6a0, 1.5, 9, 0.8, 0.85); column(x, y, z, 0xffffff, 0.5, 9, 0.55, 0.9); vring(x, my, z, 0xffe6a0, 1.9, 0.45, 0.7, 0.06); gring(x, y, z, 0xffe6a0, 2.8, 0.6, 0.8, 0.07);
      around(18, (c, s, r) => spark(x + c * 0.5, y + r * 1.6, z + s * 0.5, c * 0.5, 1.4 + r * 2.4, s * 0.5, 0.9 + r * 0.6, 0.07 + r * 0.05, r < 0.5 ? 0xffffff : 0xffdc80, 1, 0, 1.3)); break;
    case 4: // Laurel leaves
      glow(x, my, z, 0xe8e0a0, 1.8, 0.25, 0.7, 0.4);
      around(30, (c, s, r) => solid(M.LEAF, x + c * 0.15, my + (rnd() - 0.5) * 0.9, z + s * 0.15, c * (1.2 + r * 3), 2.2 + rnd() * 3, s * (1.2 + r * 3), 1.6 + rnd() * 0.8, 0.13 + r * 0.1, LAUREL[(r * 89 | 0) % 4], 4.2, 1.7));
      around(10, (c, s, r) => spark(x, my, z, c * 2, 1.5 + r * 2, s * 2, 0.7, 0.06, 0xffe08a, 0.9, 3)); break;
    case 5: // Rising shade: the soul leaves for the underworld
      glow(x, my, z, 0xb79cff, 1.9, 1.2, 0.5, 1.1); column(x, y, z, 0x9f86ff, 0.8, 2.6, 1.1, 0.5);
      for (let j = 0, m = n(11); j < m; j++) { const i = puff(x + (rnd() - 0.5) * 0.35, y + 0.15 + j * 0.14, z + (rnd() - 0.5) * 0.35, (rnd() - 0.5) * 0.3, 1.1 + j * 0.1, (rnd() - 0.5) * 0.3, 1.3 + rnd() * 0.5, 0.5, 0.95, j % 2 ? 0xcfc4ff : 0x8f7fd0, 0.42); if (i >= 0) fx.smoke.fi[i] = 0.1; }
      around(14, (c, s, r) => spark(x + c * 0.45, y + r * 1.2, z + s * 0.45, -s * 0.9, 1.2 + r * 1.6, c * 0.9, 1.1 + r * 0.6, 0.08 + r * 0.05, 0xc9b8ff, 0.95, 0, 1.4)); break;
    case 6: // Gold coins: the fare for the ferryman
      glow(x, my, z, 0xffd86a, 1.8, 0.25, 0.8, 0.4); around(24, (c, s, r) => solid(M.COIN, x, my, z, c * (0.7 + r * 1.9), 3.4 + rnd() * 2.8, s * (0.7 + r * 1.9), 1.0 + rnd() * 0.4, 0.13 + r * 0.05, r < 0.3 ? 0xffe9a0 : 0xe9b23c, 12));
      around(10, (c, s) => spark(x, my, z, c * 2, 3 + rnd() * 2, s * 2, 0.7, 0.07, 0xfff0b0, 1, 9)); break;
    case 7: // Smoke
      around(16, (c, s, r) => puff(x + c * 0.25, y + 0.2 + r * 1.4, z + s * 0.25, c * (0.5 + r), 0.5 + r * 0.6, s * (0.5 + r), 1.2 + r * 0.6, 0.8, 2.0, r < 0.5 ? 0x4d4656 : 0x857c8e, 0.8)); around(8, (c, s, r) => spark(x, my, z, c, 1 + r, s, 0.8, 0.06, 0xff8a40, 0.8, 0)); break;
    default: // Thunderclap: a bolt out of the sky
      if (bolt) { bolt([x + (rnd() - 0.5) * 2, y + 14, z + (rnd() - 0.5) * 2], [x, y + 0.1, z], '#a8dcff'); bolt([x + (rnd() - 0.5) * 3, y + 14, z + (rnd() - 0.5) * 3], [x, y + 0.6, z], '#e4f4ff'); }
      glow(x, my, z, 0xcfeaff, 4, 0.2, 1, 0.5); gring(x, y, z, 0xbfe4ff, 2.8, 0.35, 0.9, 0.08); around(16, (c, s, r) => shard(x, y + 0.2, z, c * (2 + r * 4), 1.5 + rnd() * 3, s * (2 + r * 4), 0.35 + r * 0.25, 0.14 + r * 0.1, r < 0.5 ? 0xffffff : 0x9fd4ff, 1, 8));
      around(5, (c, s) => puff(x + c * 0.4, y + 0.15, z + s * 0.4, c * 1.2, 0.3, s * 1.2, 0.9, 0.5, 1.4, 0x8a7a68, 0.3)); break;
  }
}

/** Events about a target: Polymorph landed, rooted, slowed by a trap, marked, pushed, decoy popped, a hit on a shield. x,y,z = the player's feet. */
export function skillTarget(kind, x, y, z, cam, extra) {
  if (!near(cam, x, z, 80)) return;
  if (kind === 'poly' || kind === 'polyend') { // a cloud of wool, with Circe's stars in it
    const id = 'polymorph', s = sOf(id), col = cOf(id); sign(SIGN.SUN, x, y, z, 1.4 * s, 0.7, col, alp(id, 0.9)); glow(x, y + 0.9, z, col, 2 * s, 0.3, alp(id, 0.5), 0.4);
    for (let j = 0, m = cnt(id, 16); j < m; j++) { const t = rnd() * TAU, r = rnd() * 0.45; puff(x + Math.cos(t) * r, y + 0.3 + rnd() * 1.2, z + Math.sin(t) * r, Math.cos(t) * 1.3, 0.5 + rnd() * 0.8, Math.sin(t) * 1.3, 1 + rnd() * 0.4, 0.45 * s, 1.1 * s, j % 3 ? 0xf6efe4 : 0xffc6ea, alp(id, 0.5)); }
    for (let j = 0, m = cnt(id, 9); j < m; j++) { const t = rnd() * TAU; plus(x, y + 1.0, z, Math.cos(t) * 2.2, 1.5 + rnd() * 2, Math.sin(t) * 2.2, 0.8, 0.18 * s, rnd() < 0.5 ? col : 0xffffff, alp(id, 0.95), 3); }
  } else if (kind === 'bound') { // the vines themselves grow round the player (powerfx.js vines)
    const id = 'bind'; sign(SIGN.THORN, x, y, z, 1.2 * sOf(id), 1.1, cOf(id), alp(id, 1)); leaves(id, x, y + 0.6, z, 12, IVY); rubble(id, x, y, z, 0.6, 7, 2.6);
  } else if (kind === 'trapped') {
    const id = 'slowtrap', s = sOf(id), col = cOf(id); sign(SIGN.FROST, x, y, z, 2.1 * s, 1.5, col, alp(id, 1)); ice(x, y, z, 0.45, 1.5 * s, 18, 0.75 * s, 1.3, col);
    for (let j = 0, m = cnt(id, 8); j < m; j++) { const t = rnd() * TAU; spark(x + Math.cos(t), y + 0.2 + rnd(), z + Math.sin(t), 0, 0.7, 0, 0.9, 0.07 * s, 0xffffff, alp(id, 0.9)); }
  } else if (kind === 'marked') { eye(x, y + 0.9, z); sign(SIGN.KEY, x, y, z, 1.3 * sOf('mark'), 0.7, cOf('mark'), alp('mark', 0.9)); }
  else if (kind === 'pushed') { const id = 'shockwave', s = sOf(id); sign(SIGN.SHOCK, x, y, z, 1.8 * s, 0.45, cOf(id), alp(id, 0.9)); rubble(id, x, y, z, 0.5, 6, 2.4); }
  else if (kind === 'decoypop') { const id = 'decoy'; sign(SIGN.SHOCK, x, y, z, 1.4 * sOf(id), 0.45, cOf(id), alp(id, 0.7)); shards(id, x, y + 0.1, z, 26, 3); for (let j = 0, m = cnt(id, 6); j < m; j++) { const t = rnd() * TAU; puff(x, y + 0.4 + rnd(), z, Math.cos(t) * 1.4, 0.4, Math.sin(t) * 1.4, 0.8, 0.4, 1.3, 0xa8704a, alp(id, 0.35)); } }
  else if (kind === 'shieldhit') { // sparks where a shield took a hit (extra = direction angle)
    const id = 'shield', s = sOf(id), col = cOf(id), ang = extra || 0;
    for (let j = 0, m = cnt(id, 7); j < m; j++) { const t = ang + (rnd() - 0.5) * 1.2; spark(x + Math.cos(t) * 1.15, y + 0.9 + (rnd() - 0.5) * 0.8, z + Math.sin(t) * 1.15, Math.cos(t) * 2, 0.4, Math.sin(t) * 2, 0.3, 0.08 * s, rnd() < 0.5 ? 0xffe2a0 : col, alp(id, 0.95), 5); }
  }
}
/** Your own cast: a burst at the gun and a flash. start = muzzle position in the world. */
export function skillMuzzle(id, sx, sy, sz) {
  const col = cOf(id), s = sOf(id);
  glow(sx, sy, sz, lerpC(col, 0xffffff, 0.5), 0.5 * s, 0.14, alp(id, 0.8), 0.1);
  burst(id, sx, sy, sz, 6, 1.6, 0.8, 0.045, 0.3, 4);
}
/** Overcharge: your next shot leaves the weapon wrapped in lightning. Only you see this one, so it keeps clear of your aim. */
export function overShot(sx, sy, sz, ex, ey, ez) { const id = 'overcharge'; for (let j = 0; j < 2; j++) streak(0, cOf(id), [sx, sy, sz], [ex, ey, ez], { mine: true, width: 0.45, life: 0.5, gain: alp(id, 0.9), amp: 0.12, thin: 1 }); }

// ------------------------------------------------------------------ rope (grapple)
const ropes = new Map(); // player id -> { x, y, z (the hook), t0, obj }
const ROPE_DUR = 0.6;
function startRope(id, x, y, z) { const r = ropes.get(id) || { x: 0, y: 0, z: 0, t0: 0, obj: null }; r.x = x; r.y = y; r.z = z; r.t0 = performance.now() / 1000; ropes.set(id, r); }
function dropRope(id, r) { if (r.obj) { r.obj.parent?.remove(r.obj); r.obj.userData.free(); } ropes.delete(id); }

// ------------------------------------------------------------------ zones
// ---- the cloud of the Smoke power: a heap of drifting smoke, worked out along every line of sight through it, so it is soft at the rim and blocks the view in the middle
let noise3 = null;
function noiseTexture() {
  if (noise3) return noise3; const N = 32, d = new Uint8Array(N * N * N); let h = 1234567;
  for (let i = 0; i < d.length; i++) { h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9 | 0; d[i] = (h >>> 11) & 255; }
  noise3 = new THREE.Data3DTexture(d, N, N, N); noise3.format = THREE.RedFormat; noise3.type = THREE.UnsignedByteType; noise3.minFilter = noise3.magFilter = THREE.LinearFilter; noise3.wrapS = noise3.wrapT = noise3.wrapR = THREE.RepeatWrapping; noise3.unpackAlignment = 1; noise3.needsUpdate = true; noise3.userData = { shared: true }; return noise3;
}
const cloudGeo = new THREE.SphereGeometry(1, 40, 24); cloudGeo.userData.shared = true;
const CLOUD_V = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const CLOUD_F = `precision highp float; precision highp sampler3D; varying vec3 vW; uniform sampler3D uN; uniform vec3 uC, uR; uniform float uT, uK;
float fbm(vec3 p){ return texture(uN, p).r * .55 + texture(uN, p * 2.13 + .31).r * .29 + texture(uN, p * 4.37 + .77).r * .16; }
float dens(vec3 p){ float d = 1. - length((p - uC) / uR); if (d < 0.) return 0.; vec3 q = p * .062 + vec3(uT * .006, -uT * .011, uT * .004); return smoothstep(.0, .2, d * 1.15 + (fbm(q) - .56) * 1.05) * smoothstep(0., .08, d); }
void main(){
  vec3 rd = normalize(vW - cameraPosition), o = (cameraPosition - uC) / uR, d = rd / uR; float a = dot(d, d), b = dot(o, d), c = dot(o, o) - 1., h = b * b - a * c; if (h <= 0.) discard; h = sqrt(h);
  float t0 = max(0., (-b - h) / a), t1 = (-b + h) / a; if (rd.y < 0.) t1 = min(t1, (.02 - cameraPosition.y) / rd.y); if (t1 <= t0) discard;
  float st = (t1 - t0) / float(STEPS), t = t0 + st * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), T = 1.; vec3 col = vec3(0.);
  for (int i = 0; i < STEPS; i++) { vec3 p = cameraPosition + rd * t; float k = dens(p) * smoothstep(.15, 2.6, t); if (k > .01) {
      float lit = clamp(.5 + (k - dens(p + vec3(-.35, .75, -.35))) * 1.3, 0., 1.), up = clamp((p.y - uC.y) / uR.y * .5 + .5, 0., 1.);
      vec3 s = mix(vec3(.07, .068, .08), vec3(.42, .45, .52), lit * (.35 + .65 * up)) + vec3(.13, .06, .02) * (1. - up) * lit; // moonlight from above, firelight from the sand
      float e = 1. - exp(-k * st * 1.9 * uK); col += T * e * s; T *= 1. - e; if (T < .01) break; } t += st; }
  float al = 1. - T; if (al < .004) discard; gl_FragColor = vec4(col / al, al);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
/** A cloud `r` metres wide each way, standing at (x, z). userData.tick(k, now, camera): k is how thick it is (0 gone, 1 full). */
export function smokeCloud(x, z, r) {
  const c = new THREE.Vector3(x, 1.25, z), R = new THREE.Vector3(r * 1.22, r * 0.92, r * 1.22);
  const m = new THREE.ShaderMaterial({ vertexShader: CLOUD_V, fragmentShader: CLOUD_F, defines: { STEPS: fx.reduced ? 12 : 26 }, uniforms: { uN: { value: noiseTexture() }, uC: { value: c }, uR: { value: R }, uT: { value: 0 }, uK: { value: 0 } }, transparent: true, depthWrite: false });
  const me = new THREE.Mesh(cloudGeo, m); me.position.copy(c); me.scale.copy(R).multiplyScalar(1.01); me.renderOrder = 5; me.frustumCulled = false; const v = new THREE.Vector3();
  const slot = CLOUDS.value.find((q) => q.w <= 0); slot?.set(x, z, r, 0.001); me.userData.free = () => { slot?.setW(0); m.dispose(); };
  me.userData.tick = (k, now, cam) => { slot?.setW(Math.max(0.001, k)); m.uniforms.uK.value = k; m.uniforms.uT.value = (now / 1000) % 2000; const inside = v.subVectors(cam, c).divide(R).lengthSq() < 1.08; m.side = inside ? THREE.BackSide : THREE.FrontSide; m.depthTest = !inside; }; // from inside it is all around you
  return me;
}
/** Called each frame per live zone: the swirl of a gravity well, and the clouds and scorch of smoke / fire pools. k: 0 fire, 1 smoke, 2 trap, 3 well. */
export function zoneTick(z, dt, cam) {
  if (fx.reduced || !near(cam, z.x, z.z, 70)) return;
  z.fxAcc = (z.fxAcc || 0) + dt;
  if (z.k === 3) {
    const id = 'gravity', s = sOf(id), col = cOf(id), rate = 0.06 / Math.max(0.3, iOf(id) * fx.dens); // sand and stones go round and in
    let g = 3;
    while (z.fxAcc > rate && g-- > 0) {
      z.fxAcc -= rate; const t = rnd() * TAU, r = z.r * (0.65 + rnd() * 0.35), sp = 3.4, life = r / (sp * 0.9), vx = -Math.cos(t) * sp * 0.8 - Math.sin(t) * sp * 0.75, vz = -Math.sin(t) * sp * 0.8 + Math.cos(t) * sp * 0.75, px = z.x + Math.cos(t) * r, pz = z.z + Math.sin(t) * r;
      if (rnd() < 0.55) solid(M.STONE, px, 0.12 + rnd() * 0.5, pz, vx, 0.5 + rnd() * 0.6, vz, life, 0.04 + rnd() * 0.07, rnd() < 0.5 ? 0x7d674a : 0x57476a, 0); else spark(px, 0.2 + rnd() * 1.6, pz, vx, 0.3, vz, life, 0.09 * s, rnd() < 0.3 ? 0xffffff : col, alp(id, 0.85), 0);
    }
    if (z.fxAcc > 1) z.fxAcc = 0;
  } else if (z.k === 1) {
    const id = 'smoke', s = sOf(id), rate = 0.35 / Math.max(0.3, iOf(id) * fx.dens);
    if (z.fxAcc > rate && z.t > 0.5) {
      z.fxAcc = 0; const t = rnd() * TAU, r = rnd() * z.r * 0.8;
      puff(z.x + Math.cos(t) * r, 0.5 + rnd() * 2.2, z.z + Math.sin(t) * r, (rnd() - 0.5) * 0.6, 0.2, (rnd() - 0.5) * 0.6, 2.4, 1.2 * s, 2.8 * s, 0xaab0b8, 0.18);
    }
  } else if (z.k === 2 && z.fxAcc > 0.4 / Math.max(0.3, fx.dens)) {
    z.fxAcc = 0; const t = rnd() * TAU, r = rnd() * z.r; spark(z.x + Math.cos(t) * r, 0.05, z.z + Math.sin(t) * r, 0, 0.45, 0, 0.9, 0.06 * sOf('slowtrap'), 0xeaf6ff, 0.8);
  }
}

// ------------------------------------------------------------------ auras on players
const DASH = [[-0.26, 0.35], [0.24, 0.6], [-0.2, 0.95], [0.26, 1.2], [0, 1.55]]; // sideways, height
const AURA = new Map(); // player id -> { burn: emitter, acc: seconds since the last spawn ... }
function auraOf(id) { let a = AURA.get(id); if (!a) { a = { burn: null, t: 0, tSlow: 0, tBleed: 0, tPoly: 0, tOver: 0, tBuff: 0, path: null, sheep: false, shield: 0, seen: 0 }; AURA.set(id, a); } return a; }
/**
 * Once per frame per visible player. pd = snapshot data (sf, bf, mk, ak, sh, a), x/y/z their feet, dash = they just used Dash/Blink (seconds ago, or 9).
 * dist = distance to the camera. Colour-coded and low-rate so they never hide the player: burning orange, bleeding red, slowed blue, rooted purple, sheep pink, armed = the skill's colour.
 */
export function playerAura(pd, x, y, z, dt, dist, castS, castAge, markedForMe, now) {
  const au = auraOf(pd.id); au.seen = now;
  const burning = !!(pd.sf & 4) && pd.a && dist < 90;
  if (burning && !au.burn) au.burn = addFire({ kind: 'body', x, y: y + 0.1, z, size: 0.62, i: 0.9 * Math.min(1.4, gOf('aura') + 0.2) });
  else if (!burning && au.burn) { removeFire(au.burn); au.burn = null; }
  if (au.burn) { au.burn.x = x; au.burn.y = y + 0.1; au.burn.z = z; }
  if (fx.reduced || !pd.a || dist > 45) return;
  const ga = gOf('aura') * fx.dens; if (ga < 0.05) return;
  const sf = pd.sf || 0, bf = pd.bf || 0;
  // gap-free timers: each aura spawns at its own rate (per second)
  const tick = (key, rate) => { au[key] += dt * rate * ga; if (au[key] >= 1) { au[key] -= 1; if (au[key] > 1) au[key] = 0; return true; } return false; };
  if ((sf & 8) && tick('tBleed', 5)) { const id = 'barbed', c = cOf(id); spark(x + (rnd() - 0.5) * 0.4, y + 0.9 + rnd() * 0.5, z + (rnd() - 0.5) * 0.4, 0, -0.3, 0, 0.6, 0.07 * sOf(id), c, alp(id, 0.9), 9, 1.2); }
  if ((sf & 2) && !(sf & 4) && tick('tSlow', 4)) { const id = 'nova', c = cOf(id); const t = rnd() * TAU; spark(x + Math.cos(t) * 0.45, y + 0.1 + rnd() * 0.9, z + Math.sin(t) * 0.45, 0, 0.35, 0, 0.8, 0.07 * sOf(id), rnd() < 0.5 ? 0xeaf6ff : c, alp(id, 0.85)); }
  if ((sf & 32) && tick('tPoly', 3)) { const id = 'polymorph'; plus(x + (rnd() - 0.5) * 0.7, y + 0.6 + rnd() * 0.4, z + (rnd() - 0.5) * 0.7, 0, 0.7, 0, 0.8, 0.14 * sOf(id), cOf(id), alp(id, 0.9)); }
  if ((bf & 4) && tick('tOver', 7)) arcs('overcharge', x, y, z, 1, 1.2);
  if ((bf & 10) && tick('tBuff', 3)) { const id = bf & 8 ? 'bind' : 'barbed'; spark(x + (rnd() - 0.5) * 0.5, y + 1.0 + rnd() * 0.3, z + (rnd() - 0.5) * 0.5, 0, 0.5, 0, 0.5, 0.06 * sOf(id), cOf(id), alp(id, 0.8)); }
  if (castS === 'dash' && castAge < 0.32) { // streaks of wind behind the runner
    if (!au.path) au.path = [x, y, z]; const p = au.path, dx = x - p[0], dz = z - p[2];
    if (Math.hypot(dx, dz) > 0.8) { const L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L, c = cOf(castS); for (const [o, h] of DASH) streak(2, c, [p[0] + nx * o, p[1] + h, p[2] + nz * o], [x + nx * o, y + h, z + nz * o], { width: 0.9 * sOf(castS), gain: alp(castS, 0.55), life: 1.5 }); if (rnd() < 0.7) feathers('dash', x, y + 0.9, z, 1, 0.6); au.path = [x, y, z]; }
  } else au.path = null;
}
export function dropAura(id) { const a = AURA.get(id); if (a && a.burn) removeFire(a.burn); AURA.delete(id); }
/** Players no longer around lose their burning flames. */
export function sweepAuras(now) { for (const [id, a] of AURA) if (now - a.seen > 600) dropAura(id); }

/** The chains of grappling players, each frame. handOf(id, out) fills out [x, y, z] with the weapon hand and returns false when the player is gone. */
export function ropeTick(handOf, scratch) {
  if (!ropes.size) return;
  const now = performance.now() / 1000;
  for (const [id, r] of ropes) {
    const age = now - r.t0;
    if (age > ROPE_DUR || !handOf(id, scratch)) { dropRope(id, r); continue; }
    if (!r.obj && (r.obj = chain())) fx.parent.add(r.obj); // null until its file is there
    if (r.obj) r.obj.userData.tick(scratch, [r.x, r.y, r.z], Math.min(1, age / 0.08), Math.max(0, 0.6 - age * 1.6));
  }
}
export function dropRopes() { for (const [id, r] of ropes) dropRope(id, r); }

/** The dev panel's Play button: plays a skill's cast and landing 6 m in front of the camera. */
export function previewSkill(id, camera) {
  const cx = camera.position.x, cz = camera.position.z, dx = -Math.sin(camera.rotation.y), dz = -Math.cos(camera.rotation.y), y = Math.max(0, camera.position.y - 1.6);
  const tx = cx + dx * 7, tz = cz + dz * 7, ev = { s: id, id: -99, x: tx, y, z: tz, tx, tz, r: id === 'smoke' || id === 'firepool' || id === 'gravity' ? 3 : id === 'nova' || id === 'pushback' ? 5 : 2.5, fx: tx - dx * 4, fz: tz - dz * 4, ox: cx, oy: y + 1.6, oz: cz, ex: tx, ey: y + 1.0, ez: tz };
  skillSpell(ev, false, camera.position);
  if (id === 'polymorph') skillTarget('poly', tx, y, tz, camera.position);
  if (id === 'bind') skillTarget('bound', tx, y, tz, camera.position);
  if (id === 'slowtrap') skillTarget('trapped', tx, y, tz, camera.position);
  if (id === 'mark') skillTarget('marked', tx, y, tz, camera.position);
  if (id === 'decoy') skillTarget('decoypop', tx + 2, y, tz, camera.position);
  if (id === 'shield') skillTarget('shieldhit', tx, y, tz, camera.position, 1);
  if (['bind', 'barbed', 'overcharge', 'shockwave', 'mark', 'polymorph'].includes(id)) skillTrail(id === 'bind' || id === 'barbed' || id === 'overcharge' ? 'shockwave' : id, cx + dx, y + 1.4, cz + dz, tx, y + 1, tz, false);
}
