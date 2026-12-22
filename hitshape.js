// What a shot can hit: the body of a god as it stands, leans, runs and crouches, not a tin around it. One routine for the server and the browser (sim.js rayPlayer), so what you see is what you hit.
// The numbers are measured on the real models (see docs/look.md, Hits): where nine joints are, in metres from the feet, facing -Z, x to the right, for each way of moving.
// Every god has the same thickness everywhere and a head of the same size; only where the joints are differs, by the few centimetres the models differ. test/hitshape.mjs holds them against the models.
export const HIT_JOINTS = ['head', 'neck', 'hips', 'upperarm_l', 'upperarm_r', 'forearm_l', 'forearm_r', 'hand_l', 'hand_r'];
/** head: the middle line of the head from the head joint (x, y from, z, y to). j: per joint its place standing still, then what is added when running forward, back, to the right, to the left (all at full
 *  speed), crouched, crouched and moving (on top of crouched), looking up, looking down (40 degrees). */
const SHAPE = {
  zeus: { head: [0.009, -0.011, -0.002, 0.09], j: [
    [.019, 1.567, .018, -.02, -.059, -.025, -.019, -.063, -.009, -.056, -.062, -.017, .017, -.061, -.016, -.001, -.303, -.191, -.018, -.018, -.016, -.001, -.023, .098, .0, -.016, -.1],
    [.016, 1.469, .028, -.016, -.058, -.021, -.016, -.062, -.008, -.045, -.061, -.014, .012, -.059, -.013, -.001, -.285, -.143, -.015, -.015, -.014, -.001, -.019, .061, .0, -.005, -.064],
    [.0, .942, .0, .0, -.06, .0, .0, -.063, .0, .0, -.061, .0, .0, -.059, .0, .0, -.266, .0, .0, -.01, .0, .0, .0, .0, .0, .0, .0],
    [-.203, 1.415, .033, -.015, -.065, -.016, -.008, -.069, -.006, -.035, -.087, -.042, .013, -.047, .019, -.001, -.274, -.114, -.013, -.02, -.01, -.001, -.017, .037, .0, .002, -.042],
    [.23, 1.399, .033, -.014, -.051, -.016, -.02, -.055, -.008, -.041, -.034, .019, .007, -.072, -.041, .0, -.274, -.112, -.014, -.007, -.011, .0, -.017, .036, .0, .001, -.041],
    [-.287, 1.194, .008, -.01, -.033, .005, .021, -.037, .005, -.011, -.06, -.039, -.001, -.008, .044, .001, -.257, .001, -.011, .016, -.008, .001, .009, -.045, .001, .009, .045],
    [.348, 1.29, -.141, -.011, -.059, -.007, -.022, -.054, .0, -.005, -.022, .042, -.025, -.082, -.052, -.002, -.346, -.036, -.009, -.008, -.002, .002, .056, .01, -.002, -.056, .012],
    [-.344, .972, -.065, -.003, .024, -.017, .048, .026, -.024, .026, .0, -.073, -.022, .058, .022, .0, -.264, .123, -.006, .051, -.057, .002, .052, -.123, .0, -.003, .134],
    [.33, 1.375, -.367, -.014, -.078, -.012, -.025, -.06, .005, .017, -.031, .039, -.053, -.086, -.05, -.006, -.471, -.048, -.008, -.021, .001, .004, .135, .058, -.005, -.147, -.004] ] },
  poseidon: { head: [0.01, -0.027, -0.01, 0.076], j: [
    [.019, 1.566, .018, -.02, -.059, -.026, -.019, -.063, -.009, -.069, -.062, -.023, .03, -.061, -.023, -.001, -.306, -.195, -.018, -.017, -.016, .0, -.02, .102, .0, -.02, -.103],
    [.016, 1.458, .037, -.016, -.057, -.02, -.016, -.062, -.007, -.059, -.06, -.019, .026, -.059, -.018, -.001, -.281, -.143, -.015, -.015, -.014, -.001, -.019, .061, .0, -.004, -.063],
    [.0, .931, -.01, .0, -.059, .0, .0, -.063, .0, .0, -.06, .0, .0, -.059, .0, .0, -.266, .0, .0, -.009, .0, .0, .0, .0, .0, .0, .0],
    [-.204, 1.4, .062, -.014, -.064, -.016, -.007, -.069, -.006, -.05, -.087, -.048, .03, -.047, .014, .001, -.261, -.115, -.014, -.019, -.01, .0, -.024, .034, .001, .009, -.041],
    [.23, 1.383, .062, -.014, -.048, -.015, -.02, -.054, -.008, -.057, -.033, .013, .023, -.071, -.047, .0, -.26, -.112, -.014, -.005, -.012, -.001, -.024, .033, .001, .009, -.04],
    [-.291, 1.169, .036, -.01, -.03, .007, .023, -.035, .005, -.026, -.058, -.045, .015, -.006, .04, .001, -.243, .006, -.011, .019, -.009, .001, .002, -.051, .001, .016, .049],
    [.333, 1.172, -.02, -.007, -.05, .002, -.017, -.052, .0, -.022, -.02, .038, -.001, -.078, -.054, .0, -.273, .003, -.007, .001, .0, .001, .023, -.038, .0, -.006, .044],
    [-.348, .947, -.037, -.002, .027, -.015, .05, .028, -.024, .011, .002, -.079, -.006, .06, .018, .001, -.249, .127, -.006, .054, -.057, .002, .046, -.13, .001, .005, .139],
    [.351, 1.099, -.248, -.004, -.067, .008, -.016, -.056, .008, .019, -.023, .046, -.038, -.084, -.052, -.003, -.378, .07, -.002, -.007, .01, .004, .113, -.049, -.003, -.087, .088] ] },
  athena: { head: [-0.002, 0.076, 0.009, 0.188], j: [
    [.019, 1.585, -.002, -.02, -.059, -.025, -.019, -.062, -.009, -.071, -.062, -.024, .032, -.061, -.023, -.001, -.304, -.194, -.018, -.019, -.017, -.001, -.025, .105, -.001, -.017, -.106],
    [.015, 1.481, .03, -.015, -.057, -.021, -.015, -.062, -.009, -.061, -.061, -.02, .03, -.06, -.02, .0, -.275, -.146, -.015, -.015, -.015, -.001, -.029, .063, .001, .002, -.07],
    [.0, .969, -.037, .0, -.06, .0, .0, -.063, .0, .0, -.061, .0, .0, -.059, .0, .0, -.266, .0, .0, -.011, .0, .0, .0, .0, .0, .0, .0],
    [-.165, 1.415, .03, -.013, -.063, -.015, -.007, -.067, -.006, -.05, -.082, -.043, .029, -.049, .007, .0, -.265, -.111, -.013, -.019, -.011, .0, -.023, .037, .001, .008, -.043],
    [.19, 1.402, .03, -.013, -.051, -.015, -.018, -.056, -.008, -.055, -.039, .007, .024, -.069, -.042, .0, -.265, -.109, -.013, -.008, -.012, .0, -.024, .036, .001, .008, -.042],
    [-.26, 1.163, .002, -.009, -.026, .009, .025, -.03, .006, -.023, -.051, -.04, .013, -.004, .035, .001, -.245, .02, -.01, .022, -.008, .001, .006, -.057, .001, .016, .055],
    [.303, 1.171, -.059, -.006, -.052, .003, -.015, -.053, .001, -.017, -.024, .034, -.003, -.076, -.05, -.001, -.278, .016, -.005, -.002, .002, .0, .027, -.042, -.001, -.008, .05],
    [-.314, .952, -.067, -.002, .028, -.013, .051, .03, -.022, .012, .006, -.073, -.007, .059, .014, .001, -.251, .135, -.006, .056, -.054, .002, .048, -.132, .0, .006, .139],
    [.311, 1.117, -.28, -.004, -.069, .008, -.014, -.057, .009, .022, -.028, .04, -.037, -.082, -.047, -.003, -.381, .073, -.002, -.01, .01, .004, .114, -.046, -.003, -.088, .086] ] },
  hades: { head: [0.013, -0.012, 0.06, 0.073], j: [
    [.02, 1.61, -.063, -.021, -.061, -.026, -.021, -.062, -.008, -.038, -.062, -.008, -.003, -.061, -.007, -.001, -.326, -.196, -.019, -.019, -.016, .0, -.01, .113, -.001, -.033, -.108],
    [.016, 1.499, -.032, -.017, -.06, -.021, -.016, -.062, -.007, -.027, -.062, -.005, -.006, -.06, -.004, .0, -.296, -.145, -.016, -.017, -.013, .0, -.014, .069, .0, -.014, -.069],
    [.0, .951, -.02, .0, -.06, .0, .0, -.063, .0, .0, -.061, .0, .0, -.06, .0, .0, -.266, .0, .0, -.01, .0, .0, .0, .0, .0, .0, .0],
    [-.204, 1.447, -.002, -.015, -.065, -.016, -.009, -.069, -.005, -.022, -.087, -.033, -.002, -.047, .029, -.001, -.273, -.12, -.014, -.02, -.01, -.001, -.02, .045, .0, .003, -.048],
    [.233, 1.431, -.001, -.015, -.05, -.017, -.022, -.054, -.008, -.028, -.034, .027, -.009, -.072, -.033, -.001, -.273, -.118, -.014, -.006, -.013, -.001, -.021, .043, .0, .002, -.048],
    [-.303, 1.187, -.03, -.01, -.027, .008, .026, -.031, .006, .007, -.055, -.031, -.018, -.001, .057, .001, -.253, .015, -.011, .023, -.009, .001, .01, -.053, .001, .011, .052],
    [.347, 1.194, -.098, -.007, -.052, .002, -.017, -.051, .001, .013, -.019, .055, -.036, -.079, -.041, .0, -.289, .011, -.007, -.001, .002, .001, .033, -.036, .0, -.016, .047],
    [-.354, .985, -.097, -.004, .024, -.012, .05, .027, -.02, .039, -.001, -.062, -.038, .059, .037, .0, -.259, .126, -.007, .055, -.053, .001, .049, -.124, .0, .0, .134],
    [.353, 1.146, -.311, -.005, -.068, .006, -.017, -.056, .008, .049, -.023, .06, -.069, -.084, -.038, -.003, -.39, .063, -.003, -.008, .01, .004, .117, -.039, -.003, -.093, .08] ] },
  artemis: { head: [-0.003, -0.068, 0.051, 0.092], j: [
    [.019, 1.596, -.052, -.02, -.061, -.025, -.02, -.062, -.007, -.029, -.063, -.003, -.01, -.062, -.002, -.002, -.328, -.187, -.017, -.02, -.016, .0, -.001, .109, -.001, -.039, -.102],
    [.016, 1.496, -.002, -.017, -.059, -.02, -.016, -.062, -.007, -.022, -.061, .001, -.01, -.06, .001, -.001, -.289, -.144, -.015, -.017, -.013, -.001, -.013, .068, -.001, -.013, -.067],
    [.0, .975, .01, .0, -.06, .0, .0, -.063, .0, .0, -.061, .0, .0, -.06, .0, .0, -.266, .0, .0, -.011, .0, .0, .0, .0, .0, .0, .0],
    [-.161, 1.452, .039, -.015, -.062, -.017, -.009, -.067, -.007, -.019, -.082, -.024, -.005, -.049, .026, .0, -.263, -.125, -.014, -.019, -.012, -.001, -.025, .046, .0, .005, -.052],
    [.189, 1.44, .039, -.014, -.05, -.017, -.019, -.055, -.009, -.024, -.038, .026, -.009, -.069, -.023, .001, -.262, -.124, -.015, -.008, -.013, .0, -.024, .046, .001, .006, -.052],
    [-.088, 1.687, .063, -.023, -.059, -.035, -.019, -.064, -.014, -.052, -.074, -.023, .01, -.053, .009, .0, -.282, -.247, -.022, -.023, -.023, -.002, -.051, .133, .0, -.003, -.143],
    [.163, 1.451, -.207, -.015, -.07, -.017, -.02, -.062, -.001, .01, -.048, .025, -.044, -.074, -.016, -.003, -.387, -.096, -.012, -.021, -.006, .002, .067, .067, -.003, -.088, -.038],
    [.086, 1.58, -.025, -.019, -.059, -.026, -.021, -.061, -.009, -.03, -.054, .007, -.01, -.065, -.011, -.001, -.313, -.183, -.017, -.018, -.017, .0, -.011, .102, -.001, -.028, -.098],
    [.111, 1.483, -.421, -.016, -.089, -.018, -.021, -.068, .005, .038, -.06, .019, -.072, -.076, -.008, -.007, -.498, -.083, -.009, -.033, -.001, .005, .145, .094, -.006, -.171, -.033] ] },
};
/** Thickness (radius, metres) of each part. HEAD and the rest get PAD on top: about the width of the crosshair's own line at fighting distance. */
export const PART_R = { head: 0.19, narrow: 0.82 /* its width against its depth */, torso: 0.235, shoulders: 0.13, upper: 0.1, fore: 0.082, legs: 0.2 };
const FULL = 7, FULL_CROUCH = 5.25, LOOK = 0.7;
const J = Array.from({ length: 9 }, () => [0, 0, 0]);
/** The joints of player `p` in its own frame, into J. p: { model, yaw, pitch, vx, vz, ck (how far crouched, 0..1) }. */
function joints(S, lx, lz, ck, pitch) {
  const k = 1 - ck, f = Math.min(1, Math.max(0, -lz / FULL)) * k, b = Math.min(1, Math.max(0, lz / FULL)) * k, r = Math.min(1, Math.max(0, lx / FULL)) * k, l = Math.min(1, Math.max(0, -lx / FULL)) * k, cm = ck * Math.min(1, Math.hypot(lx, lz) / FULL_CROUCH), u = Math.max(0, pitch) / LOOK, d = Math.max(0, -pitch) / LOOK;
  for (let i = 0; i < 9; i++) { const q = S.j[i], o = J[i]; for (let a = 0; a < 3; a++) o[a] = q[a] + f * q[3 + a] + b * q[6 + a] + r * q[9 + a] + l * q[12 + a] + ck * q[15 + a] + cm * q[18 + a] + u * q[21 + a] + d * q[24 + a]; }
}
/** Ray (unit direction) against a round-ended rod from (ax..) to (bx..): the distance, 0 from inside, -1 for a miss. */
function rod(ox, oy, oz, dx, dy, dz, ax, ay, az, bx, by, bz, r) {
  const bax = bx - ax, bay = by - ay, baz = bz - az, oax = ox - ax, oay = oy - ay, oaz = oz - az, baba = bax * bax + bay * bay + baz * baz, bard = bax * dx + bay * dy + baz * dz, baoa = bax * oax + bay * oay + baz * oaz, rdoa = dx * oax + dy * oay + dz * oaz, oaoa = oax * oax + oay * oay + oaz * oaz;
  const a = baba - bard * bard, b = baba * rdoa - baoa * bard, c = baba * oaoa - baoa * baoa - r * r * baba;
  if (a > 1e-9) {
    const h = b * b - a * c; if (h < 0) return -1;
    const t = (-b - Math.sqrt(h)) / a, y = baoa + t * bard;
    if (y > 0 && y < baba) { if (t >= 0) return t; if ((-b + Math.sqrt(h)) / a >= 0 && c < 0 && baoa > 0 && baoa < baba) return 0; }
    else return ball(y <= 0 ? oax : ox - bx, y <= 0 ? oay : oy - by, y <= 0 ? oaz : oz - bz, dx, dy, dz, r);
    return -1;
  }
  const t1 = ball(oax, oay, oaz, dx, dy, dz, r), t2 = ball(ox - bx, oy - by, oz - bz, dx, dy, dz, r); return t1 < 0 ? t2 : t2 < 0 ? t1 : Math.min(t1, t2);
}
function ball(x, y, z, dx, dy, dz, r) { const b = x * dx + y * dy + z * dz, c = x * x + y * y + z * z - r * r; if (c < 0) return 0; const h = b * b - c; if (h < 0) return -1; const t = -b - Math.sqrt(h); return t >= 0 ? t : -1; }
/** Ray against the legs: a block from the hips to the ground that opens along the way the player runs, as wide as the stride, so no shot slips between the legs. */
function legs(ox, oy, oz, dx, dy, dz, top, hx, hz, ux, uz, half, open, w) {
  const ex = ox - hx, ez = oz - hz, a = ex * ux + ez * uz, da = dx * ux + dz * uz, s = -ex * uz + ez * ux, ds = -dx * uz + dz * ux, g = open / top; let t0 = 0, t1 = Infinity;
  const cut = (o, d) => { if (Math.abs(d) < 1e-12) { if (o > 0) t1 = -1; return; } const t = -o / d; if (d > 0) t1 = Math.min(t1, t); else t0 = Math.max(t0, t); }; // keep what has o + d t <= 0
  cut(oy - top, dy); cut(-oy, -dy); cut(s - w, ds); cut(-s - w, -ds); cut(a - half - open + g * oy, da + g * dy); cut(-a - half - open + g * oy, -da + g * dy);
  return t0 <= t1 ? t0 : -1;
}
/** Where a ray first meets player `p`: { t, head } or null. (dx, dy, dz) has length 1. `pad`: extra thickness, `headPad`: the same for the head. */
export function rayBody(ox, oy, oz, dx, dy, dz, p, pad = 0, headPad = pad) {
  let x = ox - p.x, y = oy - p.y, z = oz - p.z; { const m = x * dx + y * dy + z * dz, q = x * x + y * y + z * z - m * m; if (q > 7.5) return null; } // nowhere near
  const S = SHAPE[p.model] || SHAPE.zeus, c = Math.cos(p.yaw || 0), s = Math.sin(p.yaw || 0), X = x * c - z * s, Z = x * s + z * c, DX = dx * c - dz * s, DZ = dx * s + dz * c, vx = p.vx || 0, vz = p.vz || 0, lx = vx * c - vz * s, lz = vx * s + vz * c, ck = p.ck ?? (p.crouch ? 1 : 0);
  joints(S, lx, lz, ck, p.pitch || 0); const [H, N, P, AL, AR, EL, ER, WL, WR] = J, R = PART_R;
  let best = -1; const see = (t) => { if (t >= 0 && (best < 0 || t < best)) best = t; };
  see(rod(X, y, Z, DX, dy, DZ, P[0], P[1] + 0.06, P[2], N[0], N[1] - 0.19, N[2], R.torso + pad));
  see(rod(X, y, Z, DX, dy, DZ, AL[0], AL[1], AL[2], AR[0], AR[1], AR[2], R.shoulders + pad));
  see(rod(X, y, Z, DX, dy, DZ, AL[0], AL[1], AL[2], EL[0], EL[1], EL[2], R.upper + pad)); see(rod(X, y, Z, DX, dy, DZ, AR[0], AR[1], AR[2], ER[0], ER[1], ER[2], R.upper + pad));
  see(rod(X, y, Z, DX, dy, DZ, EL[0], EL[1], EL[2], WL[0] + (WL[0] - EL[0]) * 0.4, WL[1] + (WL[1] - EL[1]) * 0.4, WL[2] + (WL[2] - EL[2]) * 0.4, R.fore + pad)); see(rod(X, y, Z, DX, dy, DZ, ER[0], ER[1], ER[2], WR[0] + (WR[0] - ER[0]) * 0.4, WR[1] + (WR[1] - ER[1]) * 0.4, WR[2] + (WR[2] - ER[2]) * 0.4, R.fore + pad));
  if (p.model !== 'artemis') { const m = Math.min(1, Math.hypot(lx, lz) / FULL); if (m > 0.05) see(rod(X, y, Z, DX, dy, DZ, WL[0] - 0.01, WL[1] + 0.1 * m, WL[2] - 0.38 * m, WL[0] + 0.03 * m, WL[1] - 0.02 * m, WL[2] + 0.36 * m, R.fore + pad)); } // the free hand swings while they run (hers is on the string)
  { const sp = Math.hypot(lx, lz), m = Math.min(1, sp / FULL), ux = sp > 0.4 ? lx / sp : 0, uz = sp > 0.4 ? lz / sp : -1, fwd = ck * 0.1; see(legs(X, y, Z, DX, dy, DZ, P[1] + 0.05, P[0], P[2] - fwd, ux, uz, R.legs - 0.02 + ck * 0.1 + pad, 0.36 * m + 0.02, R.legs + 0.025 + pad + 0.06 * m)); }
  const h = S.head, q = 1 / R.narrow, L = Math.hypot(DX * q, dy, DZ), th0 = rod((X - H[0] - h[0]) * q, y, Z, DX * q / L, dy / L, DZ / L, 0, H[1] + h[1], H[2] + h[2], 0, H[1] + h[3], H[2] + h[2], R.head + headPad), th = th0 < 0 ? -1 : th0 / L; // a head is deeper than it is wide
  if (th >= 0 && (best < 0 || th <= best + 0.12)) return { t: best >= 0 ? Math.min(th, best) : th, head: true }; // a shoulder or a beard a hand's breadth in front does not take the headshot away
  return best >= 0 ? { t: best, head: false } : null;
}
/** The middle of the head of `p` in the world (bots aim at it), into out [x, y, z]. */
export function headOf(p, out = [0, 0, 0]) {
  const S = SHAPE[p.model] || SHAPE.zeus, c = Math.cos(p.yaw || 0), s = Math.sin(p.yaw || 0), vx = p.vx || 0, vz = p.vz || 0; joints(S, vx * c - vz * s, vx * s + vz * c, p.ck ?? (p.crouch ? 1 : 0), p.pitch || 0);
  const x = J[0][0] + S.head[0], z = J[0][2] + S.head[2]; out[0] = p.x + x * c + z * s; out[1] = p.y + J[0][1] + (S.head[1] + S.head[3]) / 2; out[2] = p.z - x * s + z * c; return out;
}
