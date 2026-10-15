import assert from 'node:assert/strict';
import { DEV_POWERS, hasPower, withPower, cleanGrants, powersOf } from '../devpowers.js';
// on-by-default powers are denied with deny:, off-by-default ones given with power:
assert.equal(hasPower([], 'maps'), true);
assert.equal(hasPower(['deny:maps'], 'maps'), false);
assert.equal(hasPower([], 'moderate'), false);
assert.equal(hasPower(['power:moderate'], 'moderate'), true);
assert.equal(hasPower([], 'nope'), false);
let g = withPower([], 'maps', false); assert.deepEqual(g, ['deny:maps']); assert.deepEqual(withPower(g, 'maps', true), []);
g = withPower([], 'matchctl', true); assert.deepEqual(g, ['power:matchctl']); assert.deepEqual(withPower(g, 'matchctl', false), []);
assert.deepEqual(cleanGrants(['deny:maps', 'power:bogus', 'x', 'deny:maps', 5]), ['deny:maps']);
assert.deepEqual(powersOf(['deny:tuning', 'power:watchall']).sort(), DEV_POWERS.filter((p) => p.id === 'watchall' || (p.on && p.id !== 'tuning')).map((p) => p.id).sort());
for (const id of ['time', 'rename', 'replays']) { assert.ok(DEV_POWERS.some((p) => p.id === id && !p.on)); assert.equal(hasPower(['power:' + id], id), true); }
// commit powers: commit and tuneany are on until denied, committing straight to main is off until given
for (const id of ['commit', 'tuneany']) { assert.equal(hasPower([], id), true); assert.equal(hasPower(['deny:' + id], id), false); assert.deepEqual(withPower([], id, false), ['deny:' + id]); }
assert.equal(hasPower([], 'numberslive'), false); assert.equal(hasPower(['power:numberslive'], 'numberslive'), true); assert.deepEqual(cleanGrants(['deny:commit', 'power:numberslive', 'power:nope']), ['deny:commit', 'power:numberslive']);
console.log('devpowers: ok');
