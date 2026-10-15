import { fxNum } from './rigfx.js';
/**
 * The layered locomotion maths behind RigAnimator (rigpose.js), all pure so a test can run it without a skeleton:
 *   - Facing: where the legs point against where the character aims (legs follow the way you move, the waist twists, the head stays on the aim; feet turn on the spot)
 *   - gait: step length / cycle speed matched to the move speed, and the path each foot takes (planted on the ground in the stance, lifted in the swing)
 *   - solveLeg: two-bone leg IK so a planted foot really stays where it was put
 * Angles are radians; positive turns to the character's left. Lengths are in the model's own units (metres at Aim's scale).
 */
export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
export const wrap = (a) => { a %= TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };

/** Metres per step at a given ground speed (a step is one foot landing): the step rate climbs gently with speed (about 2.7 steps a second at a stroll, 4.5 at a sprint), so longer strides come from speed;
 *  the Foot planting page scales it. */
export function stepLength(speed, crK = 0) {
  const ls = (speed / (2.4 + 0.3 * speed)) * fxNum('gait', 'stepLength');
  return ls * (1 + (Math.min(1, 0.72 * fxNum('crouch', 'stride')) - 1) * crK);
}
/** Share of a leg's cycle spent on the ground: a little over half at a stroll (both feet down at once), a quarter at a sprint (a flight phase between steps, which short legs need to take long strides). */
export function stanceShare(speed, crK = 0) {
  return (0.6 - 0.38 * smooth((speed - 0.8) / 2.7)) * (1 + 0.12 * crK);
}
/** Radians of foot-cycle phase per second at this ground speed: one step per `stepLength` metres, so a planted foot moves back exactly as fast as the body goes forward. */
export function phaseRate(speed, crK = 0) {
  return speed < 0.05 ? 0 : Math.PI * speed / stepLength(speed, crK);
}

/** A foot's place along the travel line (-S behind .. +S ahead of the hip) and its lift above the ground at cycle phase psi; stance: the foot slides back at body speed, swing: it comes through. */
export function footAt(psi, S, H, share, out) {
  const m = ((psi % TAU) + TAU) % TAU, st = TAU * share;
  if (m < st) {
    const k = m / st; // stance: straight line back
    out.s = S * (1 - 2 * k); out.lift = 0; out.stance = k; out.u = -1;
  } else {
    const u = (m - st) / (TAU - st), u2 = u * u, u3 = u2 * u;
    // swing: from the rear to the front, leaving and arriving at the stance's own speed so the foot never snaps
    const sp = -2 * S * (TAU - st) / st; // ds/du of the stance carried over to the swing's own time scale
    out.s = (2 * u3 - 3 * u2 + 1) * -S + (u3 - 2 * u2 + u) * sp + (-2 * u3 + 3 * u2) * S + (u3 - u2) * sp;
    out.lift = H * Math.pow(Math.sin(Math.PI * u), 1.15); out.stance = -1; out.u = u;
  }
  return out;
}

/** Two-bone leg: where the hip joint is (0,0,0), the ankle target is (tx forward, ty down, tl to the left); returns the thigh's forward swing, sideways lift and the knee's flexion. */
export function solveLeg(l1, l2, tx, ty, tl, out) {
  const D0 = Math.hypot(tx, ty, tl);
  const D = clamp(D0, Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.9995);
  const flex = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - D * D) / (2 * l1 * l2), -1, 1));
  const delta = Math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1));
  out.pitch = Math.atan2(tx, ty) + delta; // the thigh, swung forward
  out.abd = Math.asin(clamp(tl / D, -1, 1)); // the thigh, lifted out to the left
  out.flex = flex;
  out.reach = D0 / (l1 + l2);
  return out;
}

/**
 * Legs against aim. `lyaw` is how far the legs point to the left of where the character aims; the waist takes the difference. While moving the legs turn towards the
 * way you go (folded so that backing up keeps them facing forward, limited so the waist never wrings), and they keep their heading in the world when the aim turns
 * (they trail a flick), standing still they stay put until the aim is far enough round and then the feet turn to face it.
 */
export class Facing {
  lyaw = 0;
  lastYaw = undefined;
  /** The aim's turning speed, smoothed (rad/s). */
  yr = 0;
  turning = false;
  /** 0..1 how much the feet are turning on the spot right now, and the cycle of the little steps that does it. */
  turnK = 0;
  turnPh = 0;
  /** Direction of travel against the legs (0 = along the way the legs face) and the way the legs cycle (+1 forwards, -1 backwards). */
  rho = 0;
  theta = 0;
  mvw = 0;
  update(yaw, vf, vs, speed, dt) {
    let dy = 0;
    if (yaw !== undefined && Number.isFinite(yaw)) {
      if (this.lastYaw !== undefined) dy = wrap(yaw - this.lastYaw);
      this.lastYaw = yaw;
    }
    dt = Math.max(dt, 0.001);
    this.yr += (dy / dt - this.yr) * (1 - Math.exp(-12 * dt));
    this.lyaw = wrap(this.lyaw - dy); // the legs hold their heading while the aim turns
    this.mvw = smooth((speed - 0.5) / 1.5);
    const follow = fxNum('locomotion', 'legFollow'), M = 0.96 * fxNum('locomotion', 'legLimit');
    this.theta = speed > 0.3 ? Math.atan2(-vs, vf) : 0; // + = to the left
    const folded = Math.abs(this.theta) > Math.PI / 2 ? this.theta - Math.sign(this.theta) * Math.PI : this.theta;
    const before = this.lyaw;
    if (this.mvw > 0.3) {
      const target = clamp(folded, -M, M) * follow;
      this.lyaw += (target - this.lyaw) * (1 - Math.exp(-(4 + 10 * fxNum('locomotion', 'legTurn')) * dt));
      this.turning = false;
    } else {
      const thr = 0.87 * fxNum('turnstep', 'angle');
      if (!this.turning && Math.abs(this.lyaw) > thr) this.turning = true;
      if (this.turning) {
        const sp = 5 * fxNum('turnstep', 'speed');
        const step = Math.max(Math.abs(this.lyaw) * (1 - Math.exp(-sp * dt)), 0.9 * fxNum('turnstep', 'speed') * dt);
        this.lyaw -= Math.sign(this.lyaw) * Math.min(Math.abs(this.lyaw), step);
        if (Math.abs(this.lyaw) < 0.05) this.turning = false;
      }
    }
    this.lyaw = clamp(this.lyaw, -1.5, 1.5);
    const fr = Math.abs(this.lyaw - before + dy) / dt; // how fast the feet themselves turn, apart from the aim
    this.turnK += ((this.turning && this.mvw <= 0.3 ? smooth(fr / 1.2) : 0) - this.turnK) * (1 - Math.exp(-14 * dt));
    this.turnPh += fr * dt * 2.6;
    this.rho = wrap(this.theta - this.lyaw);
  }
}
