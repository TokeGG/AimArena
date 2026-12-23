// True hitscan: a shot hits exactly what the crosshair was on (as the shooter saw it), not behind a moving target.
import assert from 'node:assert/strict';
import { Room, MAX_REWIND } from '../game.js';
import { rayPlayer } from '../sim.js';
const HEAD = 1.61, HEAD_DUCK = 1.31; // the middle of a head, standing and crouched
import { trial, rate } from './hitharness.mjs';

// the outline of the body itself is checked in test/hitshape.mjs; here the way of a shot through the server
const stand = { model: 'zeus', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, ck: 0 }, duck = { ...stand, ck: 1 };
const ray = (p, x, y, z0 = 10) => rayPlayer(x, y, z0, 0, 0, -1, p); // along -z at lateral offset x, height y
assert.equal(ray(stand, 0.6, 1.0), null, 'an arm\'s length beside the body misses');
assert.equal(ray(stand, 0, 0.2).head, false, 'legs are body'); assert.equal(ray(stand, 0, 1.2).head, false, 'chest is body'); assert.equal(ray(stand, 0, HEAD).head, true, 'head centre is a headshot');
assert.equal(ray(stand, 0, 2.0), null, 'above the head misses'); assert.equal(ray(stand, 0, -0.05), null, 'below the feet misses');
assert.equal(ray(duck, 0, HEAD_DUCK).head, true, 'crouched head'); assert.equal(ray(duck, 0, 1.75), null, 'over a crouched player'); assert.equal(ray(duck, 0, 0.8).head, false, 'crouched chest is body');
assert.ok(rayPlayer(0, 3, 6, 0, -0.4472, -0.8944, stand), 'shot from above'); assert.equal(rayPlayer(0, 0.5, 5, 0, 0, 0, stand), null);
assert.ok(rayPlayer(0.45, 1, 5, 0, 0, -1, stand, 0.5) && !rayPlayer(0.6, 1, 5, 0, 0, -1, stand, 0.5), 'aimed powers use their own, wider cylinder');

// aiming at the DISPLAYED position hits at every ping (centre mass); aiming behind misses (target strafing at 7 m/s)
for (const rtt of [0, 50, 100, 200]) {
  const cfg = { rtt, jitter: rtt ? Math.max(10, rtt * 0.2) : 0 };
  assert.equal(rate({ ...cfg, behind: 0 }, 40).hit, 1, `aim at the shown target must hit (RTT ${rtt})`);
  assert.equal(rate({ ...cfg, behind: 0.8 }, 40).hit, 0, `aim 0.8 m behind must miss (RTT ${rtt})`);
  assert.equal(rate({ ...cfg, behind: 1.0 }, 40).hit, 0, `aim 1.0 m behind must miss (RTT ${rtt})`);
  assert.equal(rate({ ...cfg, behind: 0.65 }, 40).hit, 0, `aim 0.65 m behind must miss (RTT ${rtt})`);
}
// without the view tick there is no rewind: the shot lands where the target is now (behind the picture)
assert.equal(rate({ rtt: 100, behind: 0, vtMode: 'none' }, 20).hit, 0, 'no view tick, no rewind');
// head vs body bands through the full path
assert.equal(rate({ rtt: 100, y: 1.0 }, 20).head, 0, 'chest shots are body shots');
assert.equal(rate({ rtt: 100, y: HEAD }, 20).head, 1, 'aiming at the head is a headshot');
assert.equal(rate({ rtt: 100, y: 1.8, crouch: true }, 20).hit, 0, 'shots over a crouched target miss');
assert.equal(rate({ rtt: 100, y: HEAD_DUCK, crouch: true }, 20).head, 1, 'crouched head');
// the rewind window is capped: a far-past view tick cannot reach more than MAX_REWIND ticks back
assert.ok(MAX_REWIND * 1000 / 60 <= 400);
assert.equal(rate({ rtt: 600, behind: 0 }, 20).hit, 0, 'a 600 ms connection cannot shoot people into the past');

// sub-tick interpolation: half way between two stored samples
{
  const room = new Room(2, 'hubplaza');
  const p = room.players[0];
  p.hist = [{ n: 10, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, ck: 0 }, { n: 11, x: 1, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, ck: 0 }, { n: 12, x: 3, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, ck: 0 }];
  room.tick = 12;
  assert.ok(Math.abs(room.rewound(p, 10.5).x - 0.5) < 1e-9, 'interpolates between ticks');
  assert.ok(Math.abs(room.rewound(p, 11.25).x - 1.5) < 1e-9);
  assert.equal(room.rewound(p, 11).x, 1);
  room.tick = 100; p.hist = [{ n: 99, x: 5, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, ck: 0 }, { n: 100, x: 6, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, ck: 0 }];
  assert.ok(room.rewound(p, 1).x === 5 && Math.abs(room.rewound(p, 99.5).x - 5.5) < 1e-9, 'a view tick beyond the stored history falls back to the oldest sample');
}
console.log('hitscan: ok');
