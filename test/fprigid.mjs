// First-person hands: with no skill in use only the right hand shows (the left comes up and goes away smoothly), a real-arm hand is moved and turned as one rigid piece unless
// "Arm follows (IK)" is on, and the toggle is saved per soldier.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyViewHand, supportVisible } from '../viewmodel.js';
import { setBodyNumbers, clearBodyNumbers, setActiveBody, cleanRig, fpArmIk, handNum } from '../rigfx.js';

assert.equal(supportVisible(0), false, 'no skill: the left hand is not visible');
assert.equal(supportVisible(0.01), false); assert.equal(supportVisible(0.5), true); assert.equal(supportVisible(1), true, 'skill in use: it is');
// the blend eases up and back down (main.js: k += (target - k) * min(1, dt * 12)), never popping from 0 to 1
let k = 0; const seq = []; for (let i = 0; i < 30; i++) { k += (1 - k) * Math.min(1, (1 / 60) * 12); seq.push(k); } for (let i = 0; i < 60; i++) { k += (0 - k) * Math.min(1, (1 / 60) * 12); seq.push(k); }
assert.ok(seq.every((v, i) => !i || Math.abs(v - seq[i - 1]) < 0.25), 'smooth'); assert.equal(supportVisible(seq.at(-1)), false);

const fakeHand = () => { const g = new THREE.Group(); g.userData = { side: 1, fingers: [], thumb: null, anchor: new THREE.Vector3(), kn: {} }; return g; };
const install = (body, anim) => { clearBodyNumbers(); setBodyNumbers(body, cleanRig(anim)); setActiveBody(body); };
const nums = { handR: { x: 0.03, y: -0.05, z: 0.02, rx: 10, ry: 20, rz: -5, size: 1.1 } };
for (const body of ['urban', 'tactical', 'raider', 'shadow']) {
  install(body, nums); assert.equal(fpArmIk(), false, 'IK is off by default');
  const h = fakeHand(); applyViewHand(h, 0);
  assert.deepEqual(h.position.toArray().map((v) => +v.toFixed(4)), [0.03, -0.05, 0.02], body + ': rigid translation = the numbers');
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(10 * Math.PI / 180, 20 * Math.PI / 180, -5 * Math.PI / 180)); assert.ok(Math.abs(h.quaternion.dot(q)) > 0.999999); assert.equal(h.scale.x, 1.1);
  // with IK on the hand group stays put (the arm solver moves it instead)
  install(body, { ...nums, kin: { fpIk: 1 } }); assert.equal(fpArmIk(), true); const g = fakeHand(); applyViewHand(g, 0); assert.deepEqual(g.position.toArray(), [0, 0, 0]); assert.ok(Math.abs(g.quaternion.w - 1) < 1e-9);
}
// per soldier: the toggle on the raider leaves the others alone; moving a hand changes only that soldier's numbers
clearBodyNumbers(); setBodyNumbers('raider', cleanRig({ kin: { fpIk: 1 }, handR: { x: 0.04 } })); setBodyNumbers('urban', cleanRig({}));
setActiveBody('raider'); assert.equal(fpArmIk(), true); assert.equal(handNum('r', 'x'), 0.04); setActiveBody('urban'); assert.equal(fpArmIk(), false); assert.equal(handNum('r', 'x'), 0);
console.log('fprigid ok');
