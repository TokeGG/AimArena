// First-person hands: a real-arm hand is moved and turned as one rigid piece unless "Arm follows (IK)" is on, and the toggle is saved per god.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyViewHand } from '../viewmodel.js';
import { setBodyNumbers, clearBodyNumbers, setActiveBody, cleanRig, fpArmIk, handNum } from '../rigfx.js';

const fakeHand = () => { const g = new THREE.Group(); g.userData = { side: 1, fingers: [], thumb: null, anchor: new THREE.Vector3(), kn: {} }; return g; };
const install = (body, anim) => { clearBodyNumbers(); setBodyNumbers(body, cleanRig(anim)); setActiveBody(body); };
const nums = { handR: { x: 0.03, y: -0.05, z: 0.02, rx: 10, ry: 20, rz: -5, size: 1.1 } };
for (const body of ['zeus', 'poseidon', 'athena', 'hades', 'artemis']) {
  install(body, nums); assert.equal(fpArmIk(), false, 'IK is off by default');
  const h = fakeHand(); applyViewHand(h, 0);
  assert.deepEqual(h.position.toArray().map((v) => +v.toFixed(4)), [0.03, -0.05, 0.02], body + ': rigid translation = the numbers');
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(10 * Math.PI / 180, 20 * Math.PI / 180, -5 * Math.PI / 180)); assert.ok(Math.abs(h.quaternion.dot(q)) > 0.999999); assert.equal(h.scale.x, 1.1);
  // with IK on the hand group stays put (the arm solver moves it instead)
  install(body, { ...nums, kin: { fpIk: 1 } }); assert.equal(fpArmIk(), true); const g = fakeHand(); applyViewHand(g, 0); assert.deepEqual(g.position.toArray(), [0, 0, 0]); assert.ok(Math.abs(g.quaternion.w - 1) < 1e-9);
}
// per soldier: the toggle on the raider leaves the others alone; moving a hand changes only that soldier's numbers
clearBodyNumbers(); setBodyNumbers('athena', cleanRig({ kin: { fpIk: 1 }, handR: { x: 0.04 } })); setBodyNumbers('zeus', cleanRig({}));
setActiveBody('athena'); assert.equal(fpArmIk(), true); assert.equal(handNum('r', 'x'), 0.04); setActiveBody('zeus'); assert.equal(fpArmIk(), false); assert.equal(handNum('r', 'x'), 0);
console.log('fprigid ok');
