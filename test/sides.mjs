// Team 0 plays the Enforcers, team 1 the Attackers (same slot on the other side); free-for-all keeps the pick.
import { MODELS, SIDES, modelForTeam } from '../sim.js';
import assert from 'node:assert/strict';
const keys = Object.keys(MODELS);
assert.equal(keys.length, 4);
for (const k of keys) {
  for (const t of [0, 1]) {
    const w = modelForTeam(k, t);
    assert.equal(MODELS[w].side, t === 0 ? 'enforcer' : 'attacker');
    assert.equal(MODELS[w].slot, MODELS[k].slot);
    assert.equal(modelForTeam(w, t), w);
  }
  assert.equal(modelForTeam(k, -1), k);
}
assert.deepEqual(Object.keys(SIDES), ['enforcer', 'attacker']);
console.log('sides: ok');
