// Every power has a colour of its own (the weapon turns to it while the power is ready), a name and a description of how it looks.
import assert from 'node:assert/strict';
import { SPELLS } from '../sim.js';
import { VFX_COLOR, VFX_INFO } from '../vfxdata.js';

const ids = Object.keys(SPELLS), rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
assert.deepEqual(Object.keys(VFX_COLOR).sort(), [...ids].sort()); assert.deepEqual(Object.keys(VFX_INFO).sort(), [...ids].sort());
for (const id of ids) assert.equal(VFX_INFO[id][0], SPELLS[id].name);
// the ones you make ready and then shoot are told apart by colour alone
const armed = ids.filter((id) => SPELLS[id].aim || SPELLS[id].buff);
for (const a of armed) for (const b of armed) if (a < b) { const x = rgb(VFX_COLOR[a]), y = rgb(VFX_COLOR[b]), d = Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); assert.ok(d > 70, `${a} and ${b} look alike (${d.toFixed(0)})`); }
console.log('powers: ok');
