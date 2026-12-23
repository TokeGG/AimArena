// What a shot looks like: an arrow stays where it lands, a trail keeps the brightness it was given, and no code hides behind a comment (two joined lines did, and both of these were broken by it).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { throwShot, tickShots, looseArrow, streak, clearShots } from '../godshots.js';
import { fx } from '../firefx.js';

const scene = new THREE.Scene(); fx.parent = scene;
const arrows = () => scene.children.filter((o) => o.visible && o.material?.vertexColors), trails = () => scene.children.filter((o) => o.visible && o.material?.uniforms?.uGain);
const wait = (s) => { for (let t = 0; t < s; t += 1 / 60) tickShots(t * 1000, 1 / 60); };
// against a wall: it stands there, its head in the stone, and is gone after a few seconds
looseArrow([0, 1.5, 0], [0, 1.6, -20], '#a9c4ff', true); wait(1); assert.equal(arrows().length, 1, 'the arrow stays in the wall'); assert.ok(Math.abs(arrows()[0].position.z + 19.3) < 0.05 && arrows()[0].scale.x > 1);
wait(2); assert.equal(arrows().length, 1); wait(2.5); assert.equal(arrows().length, 0, 'and is taken away again');
// one that hit somebody does not hang in the air
looseArrow([0, 1.5, 0], [0, 1.6, -20], '#a9c4ff', false); wait(0.4); assert.equal(arrows().length, 0); clearShots();
// a trail that was bright for a power is an ordinary one the next time
streak(2, '#ffffff', [0, 1, 0], [0, 1, -5], { gain: 1.7 }); assert.equal(trails()[0].material.uniforms.uGain.value, 1.7); wait(2); streak(2, '#ffffff', [0, 1, 0], [0, 1, -5]); assert.equal(trails()[0].material.uniforms.uGain.value, 1);

// your own shot is slim, short, dim round the crosshair, and stays on your hand while you run
{
  clearShots(); const eye = new THREE.PerspectiveCamera(); eye.position.set(0, 1.6, 0); const from = [0.25, 1.4, -0.7], to = [0, 1.6, -12];
  throwShot(scene, 'zeus', '#ffffff', from, to); tickShots(0, 1 / 60, eye); const full = trails().map((o) => ({ ...Object.fromEntries(Object.entries(o.material.uniforms).map(([k, v]) => [k, v.value])) }))[0]; assert.equal(full.uMine, 0); clearShots();
  throwShot(scene, 'zeus', '#ffffff', from, to, { mine: true }); assert.equal(trails().length, 1, 'no forks in your own way'); tickShots(0, 1 / 60, eye); const u = trails()[0].material.uniforms; assert.equal(u.uMine.value, 1);
  assert.ok(u.uWidth.value < full.uWidth * 0.4 && u.uLife.value < 0.13 && u.uAmp.value < full.uAmp * 0.3); eye.position.x += 1; tickShots(16, 1 / 60, eye); assert.ok(u.uA.value.distanceTo(new THREE.Vector3(1.25, 1.4, -0.7)) < 1e-6); assert.deepEqual(u.uB.value.toArray(), to);
  wait(0.25); assert.equal(trails().length, 0, 'gone long before the next one'); clearShots(); throwShot(scene, 'zeus', '#ffffff', from, to); assert.equal(trails()[0].material.uniforms.uMine.value, 0, 'the next one seen by you is somebody else\u2019s'); clearShots();
}

const root = new URL('../', import.meta.url), CODE = [/[\w)\]] [\w$.[\]]+ (=|\+=|-=) [^;]+;/, /; (return|const|let|if|for)\b/, /[\w$]+\([^)]*\);\s*$/];
for (const f of fs.readdirSync(root).filter((x) => x.endsWith('.js'))) fs.readFileSync(new URL(f, root), 'utf8').split(/\r?\n/).forEach((l, i) => { const m = /(^|[\s;{}),])\/\/ (.*)$/.exec(l); if (m && !/^\s*\/\//.test(l)) assert.ok(!CODE.some((r) => r.test(m[2])), `${f}:${i + 1}: code behind a comment: ${m[2].slice(0, 90)}`); });
console.log('shots: ok');
