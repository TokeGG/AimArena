// True hitscan: a shot hits exactly what the crosshair was on (as the shooter saw it), not behind a moving target.
import assert from 'node:assert/strict';
import { Room, MAX_REWIND } from '../game.js';
import { rayPlayer, HIT_R, HEAD_R, HEAD_Y, CROUCH_HEAD_Y, PLAYER_H, CROUCH_H } from '../sim.js';
import { trial, rate } from './hitharness.mjs';

// hit volume: body radius = the visible body, not a fat cylinder
assert.ok(HIT_R >= 0.28 && HIT_R <= 0.36, `body radius ${HIT_R}`);
const stand = { x: 0, y: 0, z: 0, crouch: false }, duck = { ...stand, crouch: true };
const ray = (p, x, y, z0 = 10) => rayPlayer(x, y, z0, 0, 0, -1, p); // along -z at lateral offset x, height y
assert.ok(ray(stand, HIT_R - 0.02, 1.0), 'inside the body width hits');
assert.equal(ray(stand, HIT_R + 0.05, 1.0), null, 'just outside the body width misses');
assert.equal(ray(stand, 0.5, 1.0), null, 'the old 0.5 m radius no longer counts');
// bands: feet to chest are body, the head sphere is a headshot, above the head and below the feet miss
assert.equal(ray(stand, 0, 0.2).head, false, 'legs are body');
assert.equal(ray(stand, 0, 1.2).head, false, 'chest is body');
assert.equal(ray(stand, 0, PLAYER_H - HEAD_R).head, true, 'head centre is a headshot');
assert.equal(ray(stand, 0, PLAYER_H + 0.05), null, 'above the head misses');
assert.equal(ray(stand, 0, -0.05), null, 'below the feet misses');
assert.equal(ray(stand, HEAD_R + 0.05, PLAYER_H - 0.1), null, 'beside the head (above the shoulders) misses');
assert.ok(ray(stand, HEAD_R - 0.03, PLAYER_H - HEAD_R), 'the head sphere is hit near its edge');
// crouching: lower head, lower top
assert.equal(ray(duck, 0, CROUCH_H - HEAD_R).head, true, 'crouched head');
assert.equal(ray(duck, 0, CROUCH_H + 0.05), null, 'a crouched player is not as tall');
assert.equal(ray(duck, 0, 1.5), null, 'standing head height misses a crouched player');
assert.equal(ray(duck, 0, CROUCH_HEAD_Y - 0.15).head, false, 'crouched chest is body');
// a downward/upward ray still works
assert.ok(rayPlayer(0, 3, 6, 0, -0.3, -1, stand), 'shot from above');
assert.equal(rayPlayer(0, 0.5, 5, 0, 0, 0, stand), null);

// aiming at the DISPLAYED position hits at every ping (centre mass); aiming behind misses (target strafing at 7 m/s)
for (const rtt of [0, 50, 100, 200]) {
  const cfg = { rtt, jitter: rtt ? Math.max(10, rtt * 0.2) : 0 };
  assert.equal(rate({ ...cfg, behind: 0 }, 40).hit, 1, `aim at the shown target must hit (RTT ${rtt})`);
  assert.equal(rate({ ...cfg, behind: 0.8 }, 40).hit, 0, `aim 0.8 m behind must miss (RTT ${rtt})`);
  assert.equal(rate({ ...cfg, behind: 1.0 }, 40).hit, 0, `aim 1.0 m behind must miss (RTT ${rtt})`);
  assert.equal(rate({ ...cfg, behind: 0.5 }, 40).hit, 0, `aim 0.5 m behind must miss (RTT ${rtt})`);
}
// without the view tick there is no rewind: the shot lands where the target is now (behind the picture)
assert.equal(rate({ rtt: 100, behind: 0, vtMode: 'none' }, 20).hit, 0, 'no view tick, no rewind');
// head vs body bands through the full path
assert.equal(rate({ rtt: 100, y: 1.0 }, 20).head, 0, 'chest shots are body shots');
assert.equal(rate({ rtt: 100, y: PLAYER_H - HEAD_R }, 20).head, 1, 'aiming at the head is a headshot');
assert.equal(rate({ rtt: 100, y: 1.65, crouch: true }, 20).hit, 0, 'shots over a crouched target miss');
assert.equal(rate({ rtt: 100, y: 1.15, crouch: true }, 20).head, 1, 'crouched head');
// the rewind window is capped: a far-past view tick cannot reach more than MAX_REWIND ticks back
assert.ok(MAX_REWIND * 1000 / 60 <= 400);
assert.equal(rate({ rtt: 600, behind: 0 }, 20).hit, 0, 'a 600 ms connection cannot shoot people into the past');

// sub-tick interpolation: half way between two stored samples
{
  const room = new Room(2, 'hubplaza');
  const p = room.players[0];
  p.hist = [{ n: 10, x: 0, y: 0, z: 0, crouch: 0 }, { n: 11, x: 1, y: 0, z: 0, crouch: 0 }, { n: 12, x: 3, y: 0, z: 0, crouch: 0 }];
  room.tick = 12;
  assert.ok(Math.abs(room.rewound(p, 10.5).x - 0.5) < 1e-9, 'interpolates between ticks');
  assert.ok(Math.abs(room.rewound(p, 11.25).x - 1.5) < 1e-9);
  assert.equal(room.rewound(p, 11).x, 1);
  room.tick = 100; p.hist = [{ n: 99, x: 5, y: 0, z: 0, crouch: 0 }, { n: 100, x: 6, y: 0, z: 0, crouch: 0 }];
  assert.ok(room.rewound(p, 1).x === 5 && Math.abs(room.rewound(p, 99.5).x - 5.5) < 1e-9, 'a view tick beyond the stored history falls back to the oldest sample');
}
console.log('hitscan: ok');
