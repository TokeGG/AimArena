// The finger rig of the four soldiers (models/*.pak): every vertex's weights sum to 1, bone counts, no NaNs, the chains hang off the hands, the pack loads, and the rigging script is repeatable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unpackModel, packModel } from '../modelpack.js';
import { parseGlb, readAccessor } from '../scripts/lib/glb.mjs';
import { addFingers, FINGERS } from '../scripts/rig-fingers.mjs';
import * as THREE from 'three';
import { Kinetic, findFingers, poseFingers, defaultPole, GRIP_PRESETS } from '../rigkin.js';
import { RigAnimator } from '../rigpose.js';

for (const name of ['ct-urban', 'ct-tactical', 't-raider', 't-shadow']) {
  const raw = fs.readFileSync(new URL(`../models/${name}.pak`, import.meta.url));
  const glb = Buffer.from(unpackModel(raw));
  const g = parseGlb(glb), J = g.json, skin = J.skins[0], jn = skin.joints.map((i) => J.nodes[i].name);
  assert.equal(jn.length, 20 + 30, `${name}: 20 body bones + 30 finger bones`);
  for (const s of ['l', 'r']) for (const f of FINGERS) for (let j = 1; j <= 3; j++) assert.ok(jn.includes(`${f}_${j}_${s}`), `${name}: ${f}_${j}_${s}`);
  // each chain: joint 1 hangs off the hand, 2 off 1, 3 off 2
  const parent = new Map(); J.nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const nodeOf = Object.fromEntries(skin.joints.map((ni, k) => [J.nodes[ni].name, ni]));
  for (const s of ['l', 'r']) for (const f of FINGERS) { assert.equal(J.nodes[parent.get(nodeOf[`${f}_1_${s}`])].name, `hand_${s}`); assert.equal(J.nodes[parent.get(nodeOf[`${f}_2_${s}`])].name, `${f}_1_${s}`); assert.equal(J.nodes[parent.get(nodeOf[`${f}_3_${s}`])].name, `${f}_2_${s}`); }
  const ibm = readAccessor(g, skin.inverseBindMatrices).data; assert.equal(ibm.length, 50 * 16); assert.ok(ibm.every(Number.isFinite));
  let fingerVerts = 0, verts = 0;
  const handIdx = Object.fromEntries(['l', 'r'].map((s) => [s, jn.indexOf('hand_' + s)]));
  for (const m of J.meshes) for (const pr of m.primitives) {
    const pos = readAccessor(g, pr.attributes.POSITION).data, jj = readAccessor(g, pr.attributes.JOINTS_0).data, ww = readAccessor(g, pr.attributes.WEIGHTS_0).data;
    for (let v = 0; v < pos.length / 3; v++) {
      verts++; let sum = 0; assert.ok(Number.isFinite(pos[v * 3] + pos[v * 3 + 1] + pos[v * 3 + 2]), 'finite position');
      for (let c = 0; c < 4; c++) { const w = ww[v * 4 + c]; assert.ok(Number.isFinite(w) && w >= 0, 'weight'); assert.ok(jj[v * 4 + c] < jn.length, 'joint index in range'); sum += w; if (jj[v * 4 + c] >= 20 && w > 0) { fingerVerts++; const side = jn[jj[v * 4 + c]].slice(-1); const hp = J.nodes[nodeOf['hand_' + side]]; void hp; } }
      assert.ok(Math.abs(sum - 1) < 2e-3, `${name}: weights sum to 1 (${sum})`);
    }
  }
  assert.ok(fingerVerts > 150, `${name}: the fingers own part of the hand mesh (${fingerVerts})`);
  assert.ok(raw.length < 1.2e6 && raw.length > 3e5, `${name}: a reasonable size (${raw.length})`);
  // the rigging is repeatable: a second pass leaves a finished file alone, and a repack reads back the same
  assert.ok(addFingers(glb).report.skipped);
  assert.deepEqual(Buffer.from(unpackModel(packModel(glb))), glb);
  // the real skeleton of this body: build it from the file, solve an arm and pose the fingers; the same inputs give the same bones
  const bones = {}, byNode = new Map(); const root = new THREE.Object3D();
  J.nodes.forEach((n, i) => { if (n.mesh !== undefined || !jn.includes(n.name)) return; const b = new THREE.Bone(); b.name = n.name; b.position.set(...(n.translation || [0, 0, 0])); bones[n.name] = b; byNode.set(i, b); });
  J.nodes.forEach((n, i) => { const b = byNode.get(i); if (!b) return; for (const c of n.children || []) { const cb = byNode.get(c); if (cb) b.add(cb); } if (!parent.has(i)) root.add(b); });
  root.updateMatrixWorld(true);
  const restPose = Object.values(bones).map((b) => [b, b.position.clone(), b.quaternion.clone()]);
  const run = () => {
    for (const [b, p, q] of restPose) { b.position.copy(p); b.quaternion.copy(q); } root.updateMatrixWorld(true);
    const a = new RigAnimator(bones, { armRest: -0.1, elbow: 0.12, stride: 0.55, style: {} }); const kin = new Kinetic(bones); assert.ok(kin.ok, `${name}: the kinetic layer accepts this skeleton`);
    a.hold = { r: { x: -1.45, z: 0.12, e: -0.55 }, l: { x: -1.38, z: -0.5, e: -0.75 }, walk: 0.3, arc: 0.3, elbowArc: 0 }; a.gripForce = 1;
    const out = [];
    for (let k = 0; k < 30; k++) {
      a.update({ phase: 0, move: 0, casting: false, time: k / 60, dt: 1 / 60, vf: 0, vs: 0, swing: -1, hand: 0, air: 0, dead: false, recoil: 0 }); root.updateMatrixWorld(true);
      const Ar = kin.r.anchor(new THREE.Vector3()), Al = kin.l.anchor(new THREE.Vector3());
      const res = kin.frame({ r: { T: Ar.clone().add(new THREE.Vector3(0.08, 0.0, 0.42)), Q: null, pole: Ar.clone().add(defaultPole(-1)) }, l: { T: Al.clone().add(new THREE.Vector3(-0.1, -0.02, 0.4)), Q: null, pole: Al.clone().add(defaultPole(1)) } }, { torso: 1, shrug: 1 });
      const fin = findFingers(bones); poseFingers(fin.r, -1, GRIP_PRESETS.pistol[1]); poseFingers(fin.l, 1, GRIP_PRESETS.cup[1]); root.updateMatrixWorld(true);
      assert.ok(res.r && res.l && !res.r.clamped, `${name}: the arm reaches a pistol-hold target`);
    }
    return Object.values(bones).flatMap((b) => b.quaternion.toArray().concat(b.getWorldPosition(new THREE.Vector3()).toArray())).map((v) => (Number.isFinite(v) ? Math.round(v * 1e6) : NaN));
  };
  const o1 = run(), o2 = run(); assert.ok(o1.every(Number.isFinite), 'no NaNs'); assert.deepEqual(o1, o2, `${name}: deterministic`);
}
console.log('fingers: ok');
