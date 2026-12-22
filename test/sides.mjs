// Five gods, any god on either team: the team shows in the colours, not in who you are.
import { MODELS, SIDES, DEFAULT_MODEL, modelForTeam } from '../sim.js';
import assert from 'node:assert/strict';
const keys = Object.keys(MODELS);
assert.deepEqual(keys, ['zeus', 'poseidon', 'athena', 'hades', 'artemis']);
for (const k of keys) {
  for (const t of [-1, 0, 1]) assert.equal(modelForTeam(k, t), k);
  const m = MODELS[k];
  assert.ok(m.greek && m.of && m.shot && m.blurb && /^#[0-9a-f]{6}$/.test(m.glow), `${k} is fully described`);
  assert.deepEqual([m.hp, m.speed, m.healMult], [150, 7, 1], 'every god plays the same');
}
assert.equal(modelForTeam('nobody', 0), DEFAULT_MODEL);
assert.equal(modelForTeam('constructor', 0), DEFAULT_MODEL);
assert.deepEqual(Object.keys(SIDES), ['blue', 'red']);
console.log('sides: ok');
