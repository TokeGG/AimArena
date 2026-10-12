// The Warrior: Aim Arena's main player model, the same knight as in MMO Arena (plate over mail, horned great helm, crest,
// pauldrons, cape) built from three.js primitives, with arms and legs on their own joints so they can swing.
// Conventions here match character.js: origin at the feet, faces -Z, gun hand on +X. (MMO builds it facing +Z, so the
// whole thing sits in a group turned half a circle.)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const HIP = 0.85;
const SKIN = 0xe8b898;
export const WARRIOR_SCALE = 0.88; // MMO's knight is ~2.1 high with the horns; Aim's hitbox is 1.8

/** Default motion numbers; the dev panel's animation editor saves a replacement set (see applyAnim). */
export const DEFAULT_ANIM = { stride: 0.7, armSwing: 0.35, bob: 0.03, gunRaise: 1.32, offHand: 1.15, lean: 0.05, crouch: 0.78, speed: 1 };

class Builder {
  constructor(outlines) {
    this.cache = new Map(); this.geos = new Map(); this.meshes = []; this.outlinesOn = outlines;
    this.outline = new THREE.MeshBasicMaterial({ color: 0x0b0806, side: THREE.BackSide });
    this.outline.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * 0.014;'); };
    this.outlining = true;
  }
  m(color, o = {}) {
    const key = `${color}|${o.metal ?? 0.1}|${o.rough ?? 0.7}|${o.glow ?? 0}`;
    let mat = this.cache.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color, metalness: o.metal ?? 0.1, roughness: o.rough ?? 0.7, emissive: o.glow ? color : 0, emissiveIntensity: o.glow ?? 0 });
      this.cache.set(key, mat);
    }
    return mat;
  }
  geo(key, make) { let g = this.geos.get(key); if (!g) { g = make(); this.geos.set(key, g); } return g; }
  add(parent, geo, mat, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); this.meshes.push(mesh);
    if (this.outlinesOn && this.outlining) { const shell = new THREE.Mesh(geo, this.outline); shell.raycast = () => {}; mesh.add(shell); }
    return mesh;
  }
  plain(fn) { const was = this.outlining; this.outlining = false; try { return fn(); } finally { this.outlining = was; } }
  box(p, w, h, d, mat, x, y, z) { return this.add(p, this.geo(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d)), mat, x, y, z); }
  rbox(p, w, h, d, mat, x, y, z, r = 0.05) { return this.add(p, this.geo(`r${w}|${h}|${d}|${r}`, () => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001))), mat, x, y, z); }
  ball(p, r, mat, x, y, z) { return this.add(p, this.geo(`s${r}`, () => new THREE.SphereGeometry(r, 16, 12)), mat, x, y, z); }
  cyl(p, rt, rb, h, mat, x, y, z, seg = 14) { return this.add(p, this.geo(`c${rt}|${rb}|${h}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)), mat, x, y, z); }
  cone(p, r, h, mat, x, y, z, seg = 12) { return this.add(p, this.geo(`n${r}|${h}|${seg}`, () => new THREE.ConeGeometry(r, h, seg)), mat, x, y, z); }
  caps(p, r, len, mat, x, y, z) { return this.add(p, this.geo(`p${r}|${len}`, () => new THREE.CapsuleGeometry(r, len, 6, 12)), mat, x, y, z); }
  torus(p, r, tube, mat, x, y, z) { return this.add(p, this.geo(`t${r}|${tube}`, () => new THREE.TorusGeometry(r, tube, 8, 24)), mat, x, y, z); }
}

function clothGeo(top, bottom, len, notch, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(-top / 2, 0); shape.lineTo(top / 2, 0); shape.lineTo(bottom / 2, -len); shape.lineTo(notch, -len + 0.1); shape.lineTo(0, -len); shape.lineTo(-notch, -len + 0.1); shape.lineTo(-bottom / 2, -len); shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}

/**
 * @param teamColor 0xrrggbb: tints the tabard, the cape and the helm crest so teams read at a glance.
 * @param opts { outlines } toon outlines (off on fast graphics)
 */
export function buildWarrior(teamColor = 0x25437d, opts = {}) {
  const b = new Builder(opts.outlines !== false);
  const steel = b.m(0xb4bccb, { metal: 0.7, rough: 0.32 });
  const steelDk = b.m(0x6b7588, { metal: 0.7, rough: 0.4 });
  const mail = b.m(0x4d576b, { metal: 0.5, rough: 0.55 });
  const team = b.m(teamColor, { rough: 0.8 });
  const gold = b.m(0xe2b53f, { metal: 0.85, rough: 0.28 });
  const leather = b.m(0x4b3425, { rough: 0.65 });

  const root = new THREE.Group(); // MMO frame: faces +Z
  const upper = new THREE.Group(); upper.position.y = HIP; root.add(upper);

  const mkLeg = (side) => {
    const g = new THREE.Group(); g.position.set(side * 0.16, HIP, 0);
    b.rbox(g, 0.23, 0.42, 0.26, mail, 0, -0.22, 0, 0.08);
    b.rbox(g, 0.245, 0.24, 0.27, steelDk, 0, -0.2, 0.01, 0.07);
    b.ball(g, 0.085, gold, 0, -0.43, 0.1).scale.set(1, 0.9, 0.7);
    b.rbox(g, 0.225, 0.32, 0.25, steel, 0, -0.58, 0.005, 0.07);
    b.rbox(g, 0.1, 0.28, 0.04, steelDk, 0, -0.58, 0.14, 0.015);
    b.torus(g, 0.12, 0.022, gold, 0, -0.72, 0).rotation.x = Math.PI / 2;
    b.rbox(g, 0.25, 0.15, 0.27, leather, 0, -0.77, 0, 0.06);
    b.rbox(g, 0.24, 0.1, 0.2, leather, 0, -0.79, 0.19, 0.05);
    root.add(g); return g;
  };
  const legL = mkLeg(1), legR = mkLeg(-1);

  b.rbox(upper, 0.6, 0.24, 0.38, mail, 0, 0.06, 0, 0.09);
  b.rbox(upper, 0.64, 0.085, 0.4, leather, 0, 0.16, 0, 0.035);
  b.rbox(upper, 0.12, 0.11, 0.05, gold, 0, 0.16, 0.2, 0.03);
  b.rbox(upper, 0.1, 0.13, 0.08, leather, 0.3, 0.07, 0.06, 0.03);
  b.rbox(upper, 0.24, 0.3, 0.04, team, 0, -0.03, 0.215, 0.015); // tabard in team colour
  b.rbox(upper, 0.24, 0.035, 0.05, gold, 0, -0.16, 0.215, 0.012);
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
    const t = b.rbox(upper, 0.17 - i * 0.015, 0.14, 0.05, i ? steelDk : steel, s * 0.255, 0.02 - i * 0.1, 0.14 + i * 0.02, 0.025);
    t.rotation.set(0.12 + i * 0.05, s * 0.35, -s * 0.06);
  }
  b.rbox(upper, 0.17, 0.12, 0.05, steel, 0, 0.03, 0.2, 0.025).rotation.x = 0.1;

  b.rbox(upper, 0.5, 0.2, 0.34, steelDk, 0, 0.33, 0, 0.08);
  b.rbox(upper, 0.56, 0.07, 0.38, steel, 0, 0.27, 0, 0.03);
  b.rbox(upper, 0.52, 0.07, 0.36, steel, 0, 0.37, 0, 0.03);
  b.rbox(upper, 0.72, 0.34, 0.42, steel, 0, 0.58, 0, 0.13);
  b.rbox(upper, 0.58, 0.3, 0.1, steel, 0, 0.56, 0.17, 0.06).rotation.x = -0.05;
  b.rbox(upper, 0.04, 0.3, 0.12, gold, 0, 0.56, 0.2, 0.015);
  b.rbox(upper, 0.6, 0.035, 0.12, gold, 0, 0.42, 0.18, 0.012);
  b.plain(() => b.ball(upper, 0.045, b.m(0xffd46a, { glow: 1.4 }), 0, 0.58, 0.245));
  b.rbox(upper, 0.62, 0.5, 0.08, steelDk, 0, 0.5, -0.2, 0.05);
  b.rbox(upper, 0.08, 0.46, 0.1, gold, 0, 0.5, -0.215, 0.02);
  b.cyl(upper, 0.075, 0.085, 0.12, b.m(SKIN), 0, 0.8, 0, 10);
  b.cyl(upper, 0.14, 0.17, 0.09, steel, 0, 0.77, 0, 14);
  b.torus(upper, 0.155, 0.017, gold, 0, 0.815, 0).rotation.x = Math.PI / 2;

  const mkArm = (side) => {
    const g = new THREE.Group(); g.position.set(side * 0.49, 0.68, 0);
    b.ball(g, 0.1, mail, 0, 0, 0);
    b.caps(g, 0.075, 0.17, mail, 0, -0.2, 0);
    b.ball(g, 0.085, gold, 0, -0.34, -0.015).scale.set(1, 0.8, 1);
    b.cyl(g, 0.098, 0.083, 0.24, steel, 0, -0.45, 0, 12);
    b.torus(g, 0.093, 0.017, gold, 0, -0.35, 0).rotation.x = Math.PI / 2;
    b.rbox(g, 0.16, 0.1, 0.17, steelDk, 0, -0.56, 0, 0.04);
    b.ball(g, 0.085, leather, 0, -0.62, 0);
    upper.add(g); return g;
  };
  const armL = mkArm(1), armR = mkArm(-1);

  for (const s of [-1, 1]) { // pauldrons
    const pd = new THREE.Group(); pd.position.set(s * 0.5, 0.73, 0); pd.rotation.z = -s * 0.28; upper.add(pd);
    b.ball(pd, 0.17, steel, 0, 0.03, 0).scale.set(1.12, 0.62, 1.1);
    for (let i = 0; i < 3; i++) b.rbox(pd, 0.3 + i * 0.045, 0.07, 0.31 + i * 0.03, i === 1 ? steelDk : steel, s * i * 0.02, -0.035 - i * 0.065, 0, 0.03);
    b.torus(pd, 0.2, 0.014, gold, 0, -0.005, 0).rotation.x = Math.PI / 2;
    b.cone(pd, 0.03, 0.09, gold, 0, 0.13, 0, 6);
  }

  const capePivot = new THREE.Group(); capePivot.position.set(0, 0.74, -0.27); upper.add(capePivot);
  const len = 0.96;
  b.add(capePivot, b.geo('cape', () => clothGeo(0.46, 0.64, len, 0.12, 0.035)), team);
  b.rbox(capePivot, 0.5, 0.07, 0.06, gold, 0, -0.02, 0, 0.025);
  b.rbox(capePivot, 0.66, 0.045, 0.05, gold, 0, -len + 0.03, 0, 0.018);
  for (const s of [-1, 1]) b.ball(capePivot, 0.04, gold, s * 0.27, 0, 0.02);

  // head: great helm with horns and a crest in the team colour
  const head = new THREE.Group(); upper.add(head);
  b.ball(head, 0.2, b.m(SKIN, { rough: 0.8 }), 0, 0.99, 0);
  b.ball(head, 0.24, steel, 0, 1.0, 0).scale.set(1, 1.04, 1.05);
  b.rbox(head, 0.31, 0.24, 0.1, steelDk, 0, 0.94, 0.17, 0.05);
  b.rbox(head, 0.46, 0.2, 0.2, steelDk, 0, 0.94, -0.02, 0.07);
  b.torus(head, 0.236, 0.02, gold, 0, 1.06, 0).rotation.x = Math.PI / 2;
  b.plain(() => {
    b.box(head, 0.25, 0.035, 0.04, b.m(0xffb347, { glow: 1.6 }), 0, 0.99, 0.228);
    b.box(head, 0.035, 0.12, 0.04, b.m(0xffb347, { glow: 1.6 }), 0, 0.93, 0.228);
  });
  for (let i = 0; i < 6; i++) {
    const k = i / 5;
    b.rbox(head, 0.05, 0.075 + 0.05 * Math.sin(k * Math.PI), 0.075, team, 0, 1.25 + 0.05 * Math.sin(k * Math.PI) - k * 0.07, 0.12 - k * 0.3, 0.02).rotation.x = 0.35 - k * 0.7;
  }
  for (const s of [-1, 1]) {
    b.cyl(head, 0.065, 0.075, 0.05, gold, s * 0.215, 1.07, 0, 10).rotation.z = Math.PI / 2 - s * 0.35;
    b.cone(head, 0.055, 0.22, b.m(0xf1ead6, { rough: 0.5 }), s * 0.27, 1.16, 0, 10).rotation.z = -s * 0.8;
    b.cone(head, 0.034, 0.2, b.m(0xf1ead6, { rough: 0.5 }), s * 0.36, 1.3, 0, 10).rotation.z = -s * 0.25;
  }

  // MMO's knight faces +Z, Aim's soldiers face -Z: turn it around, and size it to Aim's hitbox
  const group = new THREE.Group();
  group.name = 'character';
  root.rotation.y = Math.PI;
  root.scale.setScalar(WARRIOR_SCALE);
  group.add(root);
  // hand sockets, in the group's frame: where the gun is held (right hand = +X after the turn)
  group.userData.rig = { root, upper, legL, legR, armL, armR, capePivot, head };
  group.userData.warrior = true;
  group.userData.dispose = () => { for (const g of b.geos.values()) g.dispose(); for (const m of b.cache.values()) m.dispose(); b.outline.dispose(); };
  return group;
}

/** Pose the knight. `speed` = horizontal speed (m/s), `t` seconds, `crouch` 0/1, `aim` pitch (radians, + = up). Cheap enough to call per entity per frame. */
export function poseWarrior(group, t, speed, anim = DEFAULT_ANIM, o = {}) {
  const r = group.userData.rig; if (!r) return;
  const a = { ...DEFAULT_ANIM, ...anim };
  const k = Math.min(1, speed / 7);
  const ph = t * (6 + 5 * k) * a.speed;
  const sw = Math.sin(ph) * k;
  r.legL.rotation.x = sw * a.stride; r.legR.rotation.x = -sw * a.stride;
  r.upper.position.y = HIP + Math.abs(Math.cos(ph)) * a.bob * k;
  r.upper.rotation.x = a.lean * k;
  const pit = Math.max(-0.8, Math.min(0.8, o.pitch || 0));
  if (o.holdingGun !== false) { // right hand carries the rifle, left hand under the handguard
    r.armR.rotation.set(-a.gunRaise - pit * 0.6, 0, 0);
    r.armL.rotation.set(-a.offHand - pit * 0.6, 0.55, -0.1);
  } else { r.armR.rotation.set(-sw * a.armSwing, 0, 0); r.armL.rotation.set(sw * a.armSwing, 0, 0); }
  r.capePivot.rotation.x = 0.08 + 0.5 * k + Math.sin(t * 5) * 0.04;
}
