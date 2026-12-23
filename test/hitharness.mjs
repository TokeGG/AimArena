// Hit-registration measurement harness: a target strafing at 7 m/s, a shooter that sees it through the real client
// interpolation (80 ms behind, 30 Hz snapshots) and shoots through the real Room.queueInput/applyInput path.
import { Room, MAX_REWIND } from '../game.js';
import { EYE_H, DT, TICK_RATE } from '../sim.js';

const SX = -15;
export const INTERP_MS = 80; // main.js INTERP_MS
const MS = 1000 * DT;

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/** One shot. `behind` = metres aimed behind the displayed target (0 = on it); `y` = aim height above the target's feet. Returns {hit, head}. */
export function trial({ rtt = 100, jitter = 0, behind = 0, y = 1.0, speed = 7, dist = 10, seed = 1, crouch = false, vtMode = 'view' }) {
  const rnd = rng(seed);
  const room = new Room(2, 'hubplaza');
  const shooter = room.players.find((p) => p.team === 0);
  const enemy = room.players.find((p) => p.team === 1);
  for (const p of room.players) { p.isBot = false; if (p !== shooter && p !== enemy) p.alive = false; }
  room.phase = 'live'; room.phaseT = 0; room.roundT = 999;
  shooter.x = SX; shooter.z = 28; shooter.y = 0; shooter.rttMs = rtt;
  const dir = rnd() < 0.5 ? -1 : 1, x0 = SX + (rnd() - 0.5) * 3;
  const ex = (n) => x0 + dir * speed * DT * (n - 100); // tick 100 is x0
  const z = 28 - dist;
  const owd = rtt / 2;
  const jit = () => (jitter ? rnd() * jitter : 0);
  // snapshots (every 2nd tick): arrival time at the client, kept in order
  const snaps = []; let lastArr = -1;
  for (let n = 60; n <= 200; n += 2) { const arr = Math.max(lastArr, n * MS + owd + jit()); lastArr = arr; snaps.push({ n, t: arr, x: ex(n) }); }
  const tc = 120 * MS + rnd() * 2 * MS * 2; // client clock when the trigger is pulled (jittered phase vs the tick grid)
  const rt = tc - INTERP_MS;
  let a = null, b = null;
  for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].t <= rt) { a = snaps[i]; b = snaps[i + 1] || null; break; }
  const f = b ? Math.min(1, Math.max(0, (rt - a.t) / (b.t - a.t))) : 0;
  const vt = a.n + (b ? (b.n - a.n) * f : 0);
  const shownX = a.x + (b ? (b.x - a.x) * f : 0);
  const aimX = shownX - dir * behind;
  const dx = aimX - shooter.x, dy = y - (shooter.y + EYE_H), dz = z - shooter.z;
  const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
  const arrive = Math.ceil((tc + owd + jit()) / MS); // server tick that processes the packet
  enemy.crouch = crouch; enemy.ck = crouch ? 1 : 0; enemy.model = 'zeus'; enemy.yaw = 0; enemy.vx = dir * speed; enemy.vz = 0;
  for (let i = 0; i < 100; i++) { enemy.x = ex(room.tick + 1); enemy.z = z; enemy.y = 0; room.step(); }
  let res = { hit: false, head: false };
  while (room.tick < arrive + 1) {
    enemy.x = ex(room.tick + 1); enemy.z = z; enemy.y = 0; enemy.hp = 100; enemy.alive = true; enemy.crouch = crouch; enemy.ck = crouch ? 1 : 0; enemy.model = 'zeus'; enemy.yaw = 0; enemy.vx = dir * speed; enemy.vz = 0;
    if (room.tick + 1 === arrive) {
      shooter.fireCd = 0; shooter.ammo = 30;
      room.queueInput(shooter, { seq: 1, mx: 0, mz: 0, yaw, pitch, jump: false, shoot: true, q: false, e: false, vt: vtMode === 'none' ? 0 : vt });
    }
    room.events.length = 0;
    room.step();
    for (const e of room.events) if (e.k === 'hit' && e.a === shooter.id && e.v === enemy.id) res = { hit: true, head: !!e.head };
  }
  return res;
}

export function rate(cfg, n = 120) {
  let hit = 0, head = 0;
  for (let i = 0; i < n; i++) { const r = trial({ ...cfg, seed: i * 7919 + 13 }); if (r.hit) hit++; if (r.head) head++; }
  return { hit: hit / n, head: head / n };
}

if (process.argv[1] && process.argv[1].endsWith('hitharness.mjs')) {
  const rtts = [0, 50, 100, 200, 300];
  const behinds = [0, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0];
  console.log(`MAX_REWIND=${MAX_REWIND} ticks; hit % at chest height, target 7 m/s, jitter = 20% of RTT (min 10 ms when RTT>0)`);
  console.log('behind(m) | ' + rtts.map((r) => `RTT ${r}`.padStart(8)).join(' '));
  for (const bh of behinds) {
    console.log(String(bh).padStart(9) + ' | ' + rtts.map((r) => (100 * rate({ rtt: r, jitter: r ? Math.max(10, r * 0.2) : 0, behind: bh }).hit).toFixed(0).padStart(8)).join(' '));
  }
}
