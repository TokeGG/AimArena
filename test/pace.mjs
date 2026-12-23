// The automatic sharpness: leaves computers alone that keep up, helps those that do not, and takes back what does not help.
import assert from 'node:assert/strict';
import { pacer, STEPS } from '../pace.js';
const run = (p, ms, n) => { const out = []; for (let i = 0; i < n; i++) { const r = p.seen(typeof ms === 'function' ? ms(p.scale) : ms); if (r) out.push(r); } return out; };
for (const hz of [240, 144, 75, 60, 59]) { const p = pacer(); assert.deepEqual(run(p, 1000 / hz, 60), [], `${hz} pictures a second is fine`); assert.equal(p.scale, 1); }
{ const p = pacer(); assert.deepEqual(run(p, 20, 1), [], 'one slow moment is nothing'); run(p, 4, 1); assert.deepEqual(run(p, 20, 1), []); assert.equal(p.scale, 1); }
{ const p = pacer(); run(p, (s) => 26 * s * s, 12); assert.ok(p.scale < 1 && 26 * p.scale ** 2 < 1000 / 55, 'a graphics card that cannot keep up: less sharp until it can'); const at = p.scale; run(p, (s) => 26 * s * s, 40); assert.equal(p.scale, at, 'and then it stays there'); }
{ const p = pacer(); const r = run(p, 1000 / 48, 40); assert.deepEqual(r, ['scale', 'scale'], 'a 48 Hz screen: one try, taken back, never again'); assert.equal(p.scale, 1); }
{ const p = pacer(); assert.deepEqual(run(p, 40, 5), ['scale', 'scale', 'fast'], 'hopeless: Fast graphics'); assert.equal(p.scale, 1); }
{ const p = pacer(); run(p, (s) => 24 * s, 3); assert.ok(p.scale < 1); run(p, 4, 20); assert.equal(p.scale, 1, 'sharp again when the other program is done'); }
{ const p = pacer(); run(p, (s) => 60 * s * s, 40); assert.equal(p.scale, STEPS.at(-1)); p.reset(); assert.equal(p.scale, 1); }
console.log('pace: ok');
