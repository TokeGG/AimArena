// Visuals of the 18 skills: cast (muzzle burst, trail, screen flash), impact / zones (rings, decals, particles), auras on the
// players they affect. Everything is drawn with the pooled particles of firefx.js; nothing is allocated per frame. The numbers
// (intensity, size, colour per skill) can be tuned in the dev panel (Animations > Effects) and are saved with the animation numbers.
import { fx, spawn, spawnFlame, addFire, removeFire, M } from './firefx.js';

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
/** The shot of an aimed skill leaving the gun: muzzle burst and a coloured trail with a bright head. */
export function skillTrail(id, ox, oy, oz, ex, ey, ez, mine) {
  const s = sOf(id), col = cOf(id);
  trail(id, ox, oy, oz, ex, ey, ez, 0.2 * s, 0.32, alp(id, 0.8));
  if (!mine) glow(ox, oy, oz, lerpC(col, 0xffffff, 0.5), 0.9 * s, 0.18, alp(id, 0.9), 0.2); // third person: a flash at the muzzle (your own is on the gun)
  burst(id, ox, oy, oz, 8, 2.2, 1.2, 0.07, 0.35, 5);
  glow(ex, ey, ez, lerpC(col, 0xffffff, 0.4), 0.9 * s, 0.28, alp(id, 0.9), 0.1);
}
/** A skill cast or landing, from the 'spell' event. mine = cast by you. */
export function skillSpell(ev, mine, cam) {
  const id = ev.s, s = sOf(id), col = cOf(id), a = (v) => alp(id, v), x = ev.x, y = ev.y || 0, z = ev.z;
  const far = ev.tx !== undefined ? !near(cam, ev.tx, ev.tz, 90) : !near(cam, x, z, 90);
  if (far) return;
  switch (id) {
    case 'dash': {
      gring(x, y, z, col, 1.8 * s, 0.35, a(0.8));
      for (let j = 0, k = cnt(id, 10); j < k; j++) { const t = rnd() * TAU; spark(x + Math.cos(t) * 0.4, y + 0.2 + rnd() * 1.4, z + Math.sin(t) * 0.4, Math.cos(t) * 1.5, 0.4, Math.sin(t) * 1.5, 0.3, 0.1 * s, col, a(0.8), 0, 1.2); }
      if (mine) screenFlash(id, 0.22);
      break;
    }
    case 'shield': {
      gring(x, y, z, col, 1.9 * s, 0.5, a(0.85)); vring(x, y + 0.9, z, col, 1.5 * s, 0.45, a(0.7));
      burst(id, x, y + 0.9, z, 12, 2.4, 0.6, 0.08, 0.5, 0);
      if (mine) screenFlash(id, 0.3);
      break;
    }
    case 'heal': {
      gring(x, y, z, col, 1.5 * s, 0.7, a(0.8)); column(x, y, z, col, 1.2 * s, 2.4 * s, 0.7, a(0.35));
      for (let j = 0, k = cnt(id, 14); j < k; j++) { const t = rnd() * TAU, r = 0.3 + rnd() * 0.5; const i = plus(x + Math.cos(t) * r, y + 0.1 + rnd() * 0.5, z + Math.sin(t) * r, 0, 0.9 + rnd() * 1.1, 0, 0.9 + rnd() * 0.5, (0.16 + rnd() * 0.14) * s, rnd() < 0.4 ? 0xd8ffe4 : col, a(0.9)); if (i >= 0) fx.add.age[i] = -rnd() * 0.25; }
      if (mine) screenFlash(id, 0.3);
      break;
    }
    case 'shockwave': {
      if (!mine && ev.ox !== undefined) skillTrail(id, ev.ox, ev.oy - 0.25, ev.oz, ev.ex, ev.ey, ev.ez, false);
      const ix = ev.ex, iz = ev.ez, gy = Math.max(0, ev.ey - 0.9);
      gring(ix, gy, iz, col, 2.4 * s, 0.4, a(0.9)); vring(ix, gy + 0.9, iz, col, 1.4 * s, 0.3, a(0.7), 0.1);
      burst(id, ix, gy + 0.6, iz, 14, 3, 1.6, 0.1, 0.45, 5);
      for (let j = 0, k = cnt(id, 5); j < k; j++) puff(ix + (rnd() - 0.5), gy + 0.2, iz + (rnd() - 0.5), (rnd() - 0.5) * 2, 0.5, (rnd() - 0.5) * 2, 0.8, 0.4 * s, 1.1 * s, 0xb09a80, a(0.25));
      break;
    }
    case 'pushback': {
      const R = ev.r || 6;
      gring(x, y, z, col, R * s, 0.5, a(0.9), 0.14); gring(x, y, z, 0xffe0a0, R * 0.7 * s, 0.35, a(0.7), 0.1); vring(x, y + 0.9, z, 0xffe0a0, R * 0.5 * s, 0.35, a(0.45), 0.07);
      for (let j = 0, k = cnt(id, 18); j < k; j++) { const t = (j / Math.max(1, k)) * TAU + rnd() * 0.2, sp = (R * 2.4 + rnd() * 2) * s; spark(x, y + 0.3, z, Math.cos(t) * sp, 0.4, Math.sin(t) * sp, 0.35, 0.14 * s, rnd() < 0.5 ? col : 0xffe0a0, a(0.8), 0, 1.2); }
      for (let j = 0, k = cnt(id, 8); j < k; j++) { const t = rnd() * TAU; puff(x + Math.cos(t) * 0.8, y + 0.2, z + Math.sin(t) * 0.8, Math.cos(t) * 4 * s, 0.3, Math.sin(t) * 4 * s, 0.7, 0.4 * s, 1.2 * s, 0xb09a80, a(0.22)); }
      break;
    }
    case 'bind': {
      gring(x, y, z, col, 1.4 * s, 0.5, a(0.7)); burst(id, x, y + 1.0, z, 8, 1.4, 0.5, 0.07, 0.6, 0);
      break;
    }
    case 'firepool': {
      const R = ev.r || 4, gx = ev.tx, gz = ev.tz;
      gring(gx, 0, gz, col, (R + 0.6) * s, 0.6, a(0.9), 0.1); gring(gx, 0, gz, 0xffd070, R * 0.6 * s, 0.5, a(0.6), 0.12);
      glow(gx, 0.6, gz, 0xffb050, 3.4 * s, 0.4, a(0.9), 1);
      for (let j = 0, k = cnt(id, 6); j < k; j++) { const t = rnd() * TAU, r = rnd() * R * 0.7; spawnFlame(gx + Math.cos(t) * r, 0.05, gz + Math.sin(t) * r, 1.2 * s, 2.2 * s, 0.6 + rnd() * 0.3, a(0.9)); }
      burst(id, gx, 0.5, gz, 22, 4, 4, 0.1, 0.9, 7);
      if (!mine) glow(ev.ox !== undefined ? ev.ox : x, y + 1.3, z, col, 0.8, 0.15, a(0.7), 0.2);
      break;
    }
    case 'nova': {
      const R = ev.r || 6;
      gring(x, y, z, col, (R + 0.5) * s, 0.55, a(0.95), 0.12); gring(x, y, z, 0xeaf6ff, R * 0.55 * s, 0.4, a(0.75), 0.1); vring(x, y + 0.9, z, 0xeaf6ff, R * 0.4 * s, 0.4, a(0.5), 0.07);
      glow(x, y + 0.8, z, 0xcfeaff, 3.2 * s, 0.35, a(0.7), 0.5);
      for (let j = 0, k = cnt(id, 22); j < k; j++) { const t = (j / Math.max(1, k)) * TAU + rnd() * 0.3, sp = (R * 1.6 + rnd() * 3) * s; shard(x, y + 0.4, z, Math.cos(t) * sp, 2 + rnd() * 3, Math.sin(t) * sp, 0.6 + rnd() * 0.4, 0.22 * s * (0.6 + rnd() * 0.8), rnd() < 0.5 ? 0xeaf6ff : col, a(0.95), 9); }
      for (let j = 0, k = cnt(id, 10); j < k; j++) { const t = rnd() * TAU, r = rnd() * R; spark(x + Math.cos(t) * r, y + 0.1, z + Math.sin(t) * r, 0, 0.8 + rnd(), 0, 1.0, 0.09 * s, 0xffffff, a(0.8)); }
      if (mine) screenFlash(id, 0.2);
      break;
    }
    case 'barbed': { gring(x, y, z, col, 1.5 * s, 0.5, a(0.8)); burst(id, x, y + 1.0, z, 8, 1.4, 0.8, 0.07, 0.6, 3); break; }
    case 'blink': {
      const fx0 = ev.fx !== undefined ? ev.fx : x, fz0 = ev.fz !== undefined ? ev.fz : z;
      for (const [px, pz, up] of [[fx0, fz0, 1], [x, z, 0]]) {
        gring(px, y, pz, col, 1.6 * s, 0.4, a(0.85)); column(px, y, pz, col, 0.9 * s, 2.0 * s, up ? 0.5 : 0.35, a(up ? 0.45 : 0.3));
        burst(id, px, y + 1, pz, 10, 1.6, 1, 0.08, 0.5, 1);
      }
      const dx = x - fx0, dz = z - fz0, len = Math.hypot(dx, dz);
      for (let j = 0, k = Math.min(cnt(id, 16), Math.floor(len * 2)); j < k; j++) { const t = rnd(); spark(fx0 + dx * t, y + 0.3 + rnd() * 1.4, fz0 + dz * t, 0, 0.3, 0, 0.5, 0.09 * s, rnd() < 0.5 ? 0xffffff : col, a(0.9)); }
      if (mine) screenFlash(id, 0.25);
      break;
    }
    case 'grapple': {
      if (ev.ox !== undefined) { if (!mine) skillTrail(id, ev.ox, ev.oy, ev.oz, ev.ex, ev.ey, ev.ez, false); startRope(ev.id, ev.ex, ev.ey, ev.ez); }
      glow(ev.ex, ev.ey, ev.ez, 0xffffff, 0.7 * s, 0.25, a(0.9), 0.2); burst(id, ev.ex, ev.ey, ev.ez, 8, 2, 1, 0.07, 0.35, 8);
      gring(ev.ex, Math.max(0, ev.ey - 0.9), ev.ez, col, 1.2 * s, 0.3, a(0.6));
      break;
    }
    case 'smoke': {
      const R = ev.r || 4;
      gring(ev.tx, 0, ev.tz, col, (R + 0.5) * s, 0.5, a(0.55), 0.08);
      for (let j = 0, k = cnt(id, 12); j < k; j++) { const t = rnd() * TAU, r = rnd() * R * 0.5; puff(ev.tx + Math.cos(t) * r, 0.4 + rnd() * 0.8, ev.tz + Math.sin(t) * r, Math.cos(t) * 2.2, 0.7, Math.sin(t) * 2.2, 1.6, 0.8 * s, 2.4 * s, 0xaeb4bc, a(0.35)); }
      break;
    }
    case 'decoy': {
      const dx = ev.tx !== undefined ? ev.tx : x, dz = ev.tz !== undefined ? ev.tz : z;
      gring(dx, 0, dz, col, 1.4 * s, 0.4, a(0.75)); column(dx, 0, dz, col, 1.0 * s, 2.0 * s, 0.4, a(0.45)); burst(id, dx, 1, dz, 10, 1.6, 1, 0.07, 0.5, 2);
      break;
    }
    case 'slowtrap': {
      const R = ev.r || 2;
      gring(ev.tx, 0, ev.tz, col, (R + 0.4) * s, 0.45, a(0.85)); gring(ev.tx, 0, ev.tz, 0xeaf6ff, R * 0.5 * s, 0.35, a(0.6), 0.14);
      for (let j = 0, k = cnt(id, 6); j < k; j++) { const t = rnd() * TAU; spark(ev.tx + Math.cos(t) * R * 0.7, 0.1, ev.tz + Math.sin(t) * R * 0.7, 0, 1, 0, 0.6, 0.09 * s, 0xffffff, a(0.8)); }
      break;
    }
    case 'gravity': {
      const R = ev.r || 6;
      gring(ev.tx, 0, ev.tz, col, (R + 0.5) * s, 0.6, a(0.9), 0.1); glow(ev.tx, 1.2, ev.tz, col, 2.6 * s, 0.5, a(0.8), 0.4, 1.8);
      burst(id, ev.tx, 0.8, ev.tz, 14, 3, 2, 0.08, 0.7, 0);
      break;
    }
    case 'overcharge': {
      gring(x, y, z, col, 1.5 * s, 0.5, a(0.8)); vring(x, y + 1, z, 0xffffff, 1.2 * s, 0.35, a(0.6));
      for (let j = 0, k = cnt(id, 8); j < k; j++) { const t = rnd() * TAU; shard(x, y + 1.0, z, Math.cos(t) * 3, 1 + rnd() * 2, Math.sin(t) * 3, 0.3, 0.2 * s, rnd() < 0.5 ? 0xffffff : col, a(0.95), 4); }
      if (mine) screenFlash(id, 0.2);
      break;
    }
    case 'polymorph': {
      if (!mine && ev.ox !== undefined) skillTrail(id, ev.ox, ev.oy - 0.25, ev.oz, ev.ex, ev.ey, ev.ez, false);
      else glow(ev.ex, ev.ey, ev.ez, col, 0.9 * s, 0.25, a(0.8), 0.2);
      break;
    }
    default: break;
  }
}
/** Events about a target: Polymorph landed, rooted, slowed by a trap, marked, pushed, decoy popped, a hit on a shield. x,y,z = the player's feet. */
export function skillTarget(kind, x, y, z, cam, extra) {
  if (!near(cam, x, z, 80)) return;
  if (kind === 'poly' || kind === 'polyend') { // wool poof and stars
    const id = 'polymorph', s = sOf(id), col = cOf(id);
    gring(x, y, z, col, 1.8 * s, 0.5, alp(id, 0.8)); glow(x, y + 0.9, z, 0xffffff, 2.2 * s, 0.4, alp(id, 0.6), 0.4);
    for (let j = 0, k = cnt(id, 10); j < k; j++) { const t = rnd() * TAU; puff(x + Math.cos(t) * 0.3, y + 0.5 + rnd() * 0.6, z + Math.sin(t) * 0.3, Math.cos(t) * 1.6, 0.8 + rnd(), Math.sin(t) * 1.6, 0.9, 0.35 * s, 0.9 * s, 0xf4f0ec, alp(id, 0.55)); }
    for (let j = 0, k = cnt(id, 9); j < k; j++) { const t = rnd() * TAU; plus(x, y + 1.0, z, Math.cos(t) * 2.2, 1.5 + rnd() * 2, Math.sin(t) * 2.2, 0.8, 0.2 * s, rnd() < 0.5 ? col : 0xffffff, alp(id, 0.95), 3); }
  } else if (kind === 'bound') {
    const id = 'bind', s = sOf(id), col = cOf(id);
    gring(x, y, z, col, 1.5 * s, 0.6, alp(id, 0.9)); gdisc(x, y, z, col, 0.8 * s, 0.7, alp(id, 0.4), 1);
    for (let j = 0, k = cnt(id, 8); j < k; j++) { const t = (j / Math.max(1, k)) * TAU, r = 0.55; const i = column(x + Math.cos(t) * r, y, z + Math.sin(t) * r, j % 2 ? 0x7ad07a : col, 0.22 * s, (1.3 + rnd() * 0.7) * s, 0.9, alp(id, 0.85)); if (i >= 0) { fx.add.age[i] = -rnd() * 0.12; } }
  } else if (kind === 'trapped') {
    const id = 'slowtrap', s = sOf(id), col = cOf(id);
    gring(x, y, z, col, 2.4 * s, 0.45, alp(id, 0.9)); glow(x, y + 0.5, z, 0xeaf6ff, 2 * s, 0.3, alp(id, 0.6), 0.3);
    for (let j = 0, k = cnt(id, 12); j < k; j++) { const t = rnd() * TAU, sp = 2 + rnd() * 2; shard(x, y + 0.3, z, Math.cos(t) * sp, 2 + rnd() * 2, Math.sin(t) * sp, 0.6, 0.2 * s, rnd() < 0.5 ? 0xeaf6ff : col, alp(id, 0.95), 9); }
  } else if (kind === 'marked') {
    const id = 'mark', s = sOf(id), col = cOf(id);
    vring(x, y + 1.0, z, col, 0.5 * s, 0.5, alp(id, 0.9), 0.14, 3.4 * s); // closes in on the target
    glow(x, y + 1.0, z, 0xffffff, 1.2 * s, 0.3, alp(id, 0.7), 0.2);
    for (let j = 0, k = cnt(id, 6); j < k; j++) plus(x, y + 1.0, z, (rnd() - 0.5) * 3, 1 + rnd() * 2, (rnd() - 0.5) * 3, 0.6, 0.18 * s, col, alp(id, 0.9), 2);
  } else if (kind === 'pushed') {
    const id = 'shockwave', s = sOf(id), col = cOf(id);
    gring(x, y, z, col, 2 * s, 0.35, alp(id, 0.8)); burst(id, x, y + 0.6, z, 8, 2.4, 1.2, 0.09, 0.4, 5);
    for (let j = 0, k = cnt(id, 4); j < k; j++) puff(x + (rnd() - 0.5), y + 0.2, z + (rnd() - 0.5), (rnd() - 0.5) * 2, 0.5, (rnd() - 0.5) * 2, 0.7, 0.4 * s, 1 * s, 0xb09a80, alp(id, 0.22));
  } else if (kind === 'decoypop') {
    const id = 'decoy', s = sOf(id), col = cOf(id);
    gring(x, y, z, col, 1.8 * s, 0.35, alp(id, 0.85)); glow(x, y + 1, z, 0xfff0b0, 2.4 * s, 0.3, alp(id, 0.7), 0.3);
    for (let j = 0, k = cnt(id, 14); j < k; j++) { const t = rnd() * TAU, sp = 2 + rnd() * 3; shard(x, y + 1, z, Math.cos(t) * sp, 1 + rnd() * 3, Math.sin(t) * sp, 0.6, 0.2 * s, rnd() < 0.5 ? 0xfff0b0 : col, alp(id, 0.95), 8); }
  } else if (kind === 'shieldhit') { // a small ripple of sparks where a shield took a hit (extra = direction angle)
    const id = 'shield', s = sOf(id), col = cOf(id), ang = extra || 0;
    for (let j = 0, k = cnt(id, 6); j < k; j++) { const t = ang + (rnd() - 0.5) * 1.6; spark(x + Math.cos(t) * 1.1, y + 0.9 + (rnd() - 0.5) * 0.8, z + Math.sin(t) * 1.1, Math.cos(t) * 1.6, 0.4, Math.sin(t) * 1.6, 0.3, 0.1 * s, rnd() < 0.5 ? 0xffffff : col, alp(id, 0.95)); }
  }
}
/** Your own cast: a burst at the gun and a flash. start = muzzle position in the world. */
export function skillMuzzle(id, sx, sy, sz) {
  const col = cOf(id), s = sOf(id);
  glow(sx, sy, sz, lerpC(col, 0xffffff, 0.5), 0.5 * s, 0.14, alp(id, 0.8), 0.1);
  burst(id, sx, sy, sz, 6, 1.6, 0.8, 0.045, 0.3, 4);
}
/** Overcharge: your next shot leaves the gun with a lightning burst. */
export function overShot(sx, sy, sz, ex, ey, ez) {
  const id = 'overcharge'; trail(id, sx, sy, sz, ex, ey, ez, 0.16, 0.25, alp(id, 0.7));
  for (let j = 0, k = cnt(id, 7); j < k; j++) { const t = rnd() * TAU; shard(sx, sy, sz, Math.cos(t) * 2, (rnd() - 0.3) * 2, Math.sin(t) * 2, 0.2, 0.14, rnd() < 0.5 ? 0xffffff : cOf(id), 0.95, 0); }
}

// ------------------------------------------------------------------ rope (grapple)
const ropes = new Map(); // player id -> { x, y, z (the hook), t0 }
const ROPE_DUR = 0.6;
function startRope(id, x, y, z) { const r = ropes.get(id) || { x: 0, y: 0, z: 0, t0: 0 }; r.x = x; r.y = y; r.z = z; r.t0 = performance.now() / 1000; ropes.set(id, r); }

// ------------------------------------------------------------------ zones
/** Called each frame per live zone: the swirl of a gravity well, and the clouds and scorch of smoke / fire pools. k: 0 fire, 1 smoke, 2 trap, 3 well. */
export function zoneTick(z, dt, cam) {
  if (fx.reduced || !near(cam, z.x, z.z, 70)) return;
  z.fxAcc = (z.fxAcc || 0) + dt;
  if (z.k === 3) {
    const id = 'gravity', s = sOf(id), col = cOf(id), rate = 0.045 / Math.max(0.3, iOf(id) * fx.dens);
    let g = 3;
    while (z.fxAcc > rate && g-- > 0) {
      z.fxAcc -= rate; const t = rnd() * TAU, r = z.r * (0.7 + rnd() * 0.3);
      const sp = 3.2;
      const i = spark(z.x + Math.cos(t) * r, 0.2 + rnd() * 2, z.z + Math.sin(t) * r, (-Math.cos(t) * sp * 0.8) - Math.sin(t) * sp * 0.6, 0.2, (-Math.sin(t) * sp * 0.8) + Math.cos(t) * sp * 0.6, r / (sp * 0.9), 0.12 * s, rnd() < 0.3 ? 0xffffff : col, alp(id, 0.85), 0);
    }
    if (z.fxAcc > 1) z.fxAcc = 0;
  } else if (z.k === 1) {
    const id = 'smoke', s = sOf(id), rate = 0.35 / Math.max(0.3, iOf(id) * fx.dens);
    if (z.fxAcc > rate && z.t > 0.5) {
      z.fxAcc = 0; const t = rnd() * TAU, r = rnd() * z.r * 0.8;
      puff(z.x + Math.cos(t) * r, 0.5 + rnd() * 2.2, z.z + Math.sin(t) * r, (rnd() - 0.5) * 0.6, 0.2, (rnd() - 0.5) * 0.6, 2.4, 1.2 * s, 2.8 * s, 0xaab0b8, 0.18);
    }
  } else if (z.k === 2 && z.fxAcc > 0.35 / Math.max(0.3, fx.dens)) {
    z.fxAcc = 0; const id = 'slowtrap', t = rnd() * TAU, r = rnd() * z.r;
    spark(z.x + Math.cos(t) * r, 0.05, z.z + Math.sin(t) * r, 0, 0.5, 0, 0.8, 0.08 * sOf(id), 0xeaf6ff, 0.8 * (z.tm === undefined ? 1 : 1));
  }
}
/** A new fire pool: scorch mark on the ground (dark, drawn over the floor) plus an ignition flare. Returns nothing; the flames are an emitter the zone owns. */
export function firePoolLanded(x, z, r) { const id = 'firepool'; const i = spawn(true, M.GROUND_DISC, x, 0.03, z, 0, 0, 0, 14, r * 2, r * 2, 0x120a06, 0.45); if (i >= 0) { fx.smoke.prm[i] = 0; fx.smoke.fi[i] = 0.04; fx.smoke.drag[i] = 0; } }

// ------------------------------------------------------------------ auras on players
const AURA = new Map(); // player id -> { burn: emitter, acc: seconds since the last spawn ... }
function auraOf(id) { let a = AURA.get(id); if (!a) { a = { burn: null, t: 0, tSlow: 0, tRoot: 0, tBleed: 0, tPoly: 0, tMark: 0, tArm: 0, tOver: 0, tBuff: 0, tDash: 0, sheep: false, shield: 0, seen: 0 }; AURA.set(id, a); } return a; }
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
  if ((sf & 1) && tick('tRoot', 3)) { const id = 'bind', c = cOf(id), t = rnd() * TAU; column(x + Math.cos(t) * 0.5, y, z + Math.sin(t) * 0.5, rnd() < 0.5 ? 0x7ad07a : c, 0.16 * sOf(id), (0.9 + rnd() * 0.6) * sOf(id), 0.7, alp(id, 0.7)); }
  if ((sf & 32) && tick('tPoly', 3)) { const id = 'polymorph'; plus(x + (rnd() - 0.5) * 0.7, y + 0.6 + rnd() * 0.4, z + (rnd() - 0.5) * 0.7, 0, 0.7, 0, 0.8, 0.14 * sOf(id), cOf(id), alp(id, 0.9)); }
  if (markedForMe && tick('tMark', 1.1)) { const id = 'mark'; vring(x, y + 2.7, z, cOf(id), 0.4 * sOf(id), 0.8, alp(id, 0.8), 0.14, 0.1); }
  if (pd.ak && tick('tArm', 4)) { const c = cOf(pd.ak); spark(x + (rnd() - 0.5) * 0.4, y + 1.1 + rnd() * 0.3, z + (rnd() - 0.5) * 0.4, 0, 0.7, 0, 0.6, 0.07 * sOf(pd.ak), c, alp(pd.ak, 0.85)); }
  if ((bf & 4) && tick('tOver', 9)) { const c = cOf('overcharge'); shard(x + (rnd() - 0.5) * 0.7, y + 0.9 + rnd() * 0.6, z + (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 1.5, (rnd() - 0.5) * 1.5, (rnd() - 0.5) * 1.5, 0.14, 0.1 * sOf('overcharge'), rnd() < 0.5 ? 0xffffff : c, 0.95, 0); }
  if ((bf & 10) && tick('tBuff', 3)) { const id = bf & 8 ? 'bind' : 'barbed'; spark(x + (rnd() - 0.5) * 0.5, y + 1.0 + rnd() * 0.3, z + (rnd() - 0.5) * 0.5, 0, 0.5, 0, 0.5, 0.06 * sOf(id), cOf(id), alp(id, 0.8)); }
  if (castS && castAge < 0.3 && (castS === 'dash' || castS === 'blink') && tick('tDash', 40)) { const c = cOf(castS); glow(x, y + 0.9, z, c, 0.8 * sOf(castS), 0.3, alp(castS, 0.4), 0.2, 1.6); }
  if (castS === 'dash' && castAge < 0.3 && au.tDash < 0.5) { /* trail drawn above */ }
}
export function dropAura(id) { const a = AURA.get(id); if (a && a.burn) removeFire(a.burn); AURA.delete(id); }
/** Players no longer around lose their burning flames. */
export function sweepAuras(now) { for (const [id, a] of AURA) if (now - a.seen > 600) dropAura(id); }

/** Ropes of casting players, each frame. posOf(id, out) fills out [x, y, z] with the hand and returns false when the player is gone. */
export function ropeTick(posOf, scratch) {
  if (!ropes.size) return;
  const now = performance.now() / 1000;
  for (const [id, r] of ropes) {
    const age = now - r.t0;
    if (age > ROPE_DUR || !posOf(id, scratch)) { ropes.delete(id); continue; }
    const col = cOf('grapple'), n = fx.reduced ? 6 : 12, ax = scratch[0], ay = scratch[1] + 1.1, az = scratch[2];
    for (let j = 1; j < n; j++) { const t = j / n, sag = Math.sin(t * Math.PI) * 0.08 * (1 - age / ROPE_DUR); glow(ax + (r.x - ax) * t, ay + (r.y - ay) * t - sag, az + (r.z - az) * t, j % 2 ? col : 0xffffff, 0.14 * sOf('grapple'), 0.07, 0.8, 0.1, 1.3); }
    glow(r.x, r.y, r.z, 0xffffff, 0.35, 0.07, 0.9, 0.2);
  }
}

/** The dev panel's Play button: plays a skill's cast and landing 6 m in front of the camera. */
export function previewSkill(id, camera) {
  const cx = camera.position.x, cz = camera.position.z, dx = -Math.sin(camera.rotation.y), dz = -Math.cos(camera.rotation.y), y = Math.max(0, camera.position.y - 1.6);
  const tx = cx + dx * 7, tz = cz + dz * 7, ev = { s: id, id: -99, x: tx, y, z: tz, tx, tz, r: id === 'smoke' || id === 'firepool' || id === 'gravity' ? 3 : id === 'nova' || id === 'pushback' ? 5 : 2.5, fx: tx - dx * 4, fz: tz - dz * 4, ox: cx, oy: y + 1.6, oz: cz, ex: tx, ey: y + 1.0, ez: tz };
  skillSpell(ev, false, camera.position);
  if (id === 'firepool') firePoolLanded(tx, tz, 3);
  if (id === 'polymorph') skillTarget('poly', tx, y, tz, camera.position);
  if (id === 'bind') skillTarget('bound', tx, y, tz, camera.position);
  if (id === 'slowtrap') skillTarget('trapped', tx, y, tz, camera.position);
  if (id === 'mark') skillTarget('marked', tx, y, tz, camera.position);
  if (id === 'decoy') skillTarget('decoypop', tx + 2, y, tz, camera.position);
  if (id === 'shield') skillTarget('shieldhit', tx, y, tz, camera.position, 1);
}
