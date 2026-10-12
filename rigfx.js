// Animation numbers for the rigged characters (1 is as the model moves by default). The Animations page edits these through
// setFx(); the animator reads them every frame with fxNum(). Bounds are the same as MMO's.
const m = (label, hint, min = 0, max = 2.5) => ({ label, hint, min, max });
export const FX_INFO = {
  jump: { title: 'Jumping', fields: {
    legTuck: m('Knees pulled up', 'How high the knees come up in the air (0 keeps the legs hanging, 1 is normal, more pulls them to the chest).'),
    armSwing: m('Arms swing', 'How far the arms swing up with the take-off and out for balance.'),
    landingDip: m('Landing squat', 'How deep the knees give when the feet touch the ground (0 lands stiff).'),
  } },
  walking: { title: 'Walking', fields: {
    strideScale: m('Stride length', 'How far the legs swing with each step at a walk.'),
    armSwing: m('Arm swing', 'How far the arms swing at a walk.'),
    lean: m('Lean', 'How far the body leans forward at a walk.'),
    bounce: m('Bounce', 'How much the body rises and falls with each step at a walk.'),
  } },
  crouch: { title: 'Crouching', fields: {
    depth: m('Depth', 'How deep the knees bend and the body sinks (1 is the normal crouch).'),
    stride: m('Step length', 'How long the steps are while crouch-walking.'),
    speed: m('Crouch speed', 'How fast the body drops into the crouch and gets back up (2 is twice as fast).', 0.3, 3),
  } },
  running: { title: 'Running', fields: {
    strideScale: m('Stride length', 'How far the legs swing with each step.'),
    armSwing: m('Arm swing', 'How far the arms swing against the legs while moving.'),
    lean: m('Lean into the run', 'How far the body leans forward at speed.'),
    bounce: m('Bounce', 'How much the body rises and falls with each step.'),
  } },
  idle: { title: 'Standing still', fields: { breathing: m('Breathing', 'How much the chest rises and falls while idle (0 stands perfectly still).') } },
  attack: { title: 'Melee swings (unused by guns)', fields: {
    swingSpeed: m('Swing speed', '', 0.4, 2.5), armArc: m('Arm swing size', ''), bodyTwist: m('Body twist', ''), hipTurn: m('Hip turn', ''),
    legPlant: m('Foot planting', ''), lunge: m('Lunge forward', ''), lean: m('Lean into the blow', ''),
  } },
};
let values = {};
/** Replace the saved numbers ({ running: { lean: 1.2 } }); anything missing or out of range falls back to 1. */
export function setFx(v) { values = v && typeof v === 'object' ? v : {}; }
export function getFx() { return values; }
export function fxNum(group, key) {
  const info = FX_INFO[group]?.fields[key];
  if (!info) return 1;
  const v = values[group]?.[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) return 1;
  return Math.min(info.max, Math.max(info.min, v));
}

// ---- the body-parts editor's numbers (MMO's Models page options): per-bone adjustments, pose and style
/** Bones by body area, in the order the editor lists them. */
export const BONE_GROUPS = [
  ['Torso', ['hips', 'spine', 'chest', 'neck', 'head']],
  ['Left arm', ['shoulder_l', 'upperarm_l', 'forearm_l', 'hand_l']],
  ['Right arm', ['shoulder_r', 'upperarm_r', 'forearm_r', 'hand_r']],
  ['Left leg', ['thigh_l', 'shin_l', 'foot_l']],
  ['Right leg', ['thigh_r', 'shin_r', 'foot_r']],
];
export const BONE_LABEL = { hips: 'Hips', spine: 'Lower back', chest: 'Chest', neck: 'Neck', head: 'Head', shoulder_l: 'Left shoulder', upperarm_l: 'Left upper arm', forearm_l: 'Left forearm', hand_l: 'Left hand', shoulder_r: 'Right shoulder', upperarm_r: 'Right upper arm', forearm_r: 'Right forearm', hand_r: 'Right hand', thigh_l: 'Left thigh', shin_l: 'Left shin', foot_l: 'Left foot', thigh_r: 'Right thigh', shin_r: 'Right shin', foot_r: 'Right foot' };
/** key: [label, min, max, step, default, hint] (angles in degrees, distances in metres). */
export const BONE_FIELDS = {
  rx: ['Lean forward / back (°)', -90, 90, 1, 0, 'Rotates the part forward or back on top of whatever the animation does.'],
  ry: ['Turn (°)', -90, 90, 1, 0, 'Turns the part left or right.'],
  rz: ['Tilt sideways (°)', -90, 90, 1, 0, 'Tilts the part towards a shoulder.'],
  tw: ['Twist along the limb (°)', -90, 90, 1, 0, 'Rolls a limb around its own length.'],
  size: ['Size', 0.3, 2, 0.01, 1, 'Scales the part (and what hangs off it).'],
  px: ['Move sideways (m)', -0.4, 0.4, 0.005, 0, 'Slides the part to its left or right.'],
  py: ['Move up / down (m)', -0.4, 0.4, 0.005, 0, 'Slides the part up or down.'],
  pz: ['Move forward / back (m)', -0.4, 0.4, 0.005, 0, 'Slides the part forward or back.'],
};
export const POSE_FIELDS = {
  armRest: ['Arm rest angle (°)', -60, 60, 1, -5.7, 'How far the arms hang forward or back when relaxed. Radian-based in the animator: shown in degrees.', true],
  elbow: ['Elbow bend (°)', 0, 90, 1, 6.9, 'How much the elbows stay bent.', true],
  armIn: ['Arms in (°)', -30, 60, 1, 0, 'Pulls the arms towards the body (for a model whose arms stand out).', true],
  legIn: ['Legs in (°)', -10, 30, 1, 0, 'Brings the legs closer together at rest.', true],
  stride: ['Stride', 0.1, 1.2, 0.01, 0.55, 'How far the legs swing in a step.'],
  rightSwing: ['Right arm swing', 0, 1.5, 0.05, 1, 'How much the right arm swings against the legs.'],
};
export const STYLE_FIELDS = {
  bounce: ['Step bounce', 0, 2, 0.05, 0.8, 'How much the hips bob with each step.'],
  sway: ['Hip and shoulder roll', 0, 2, 0.05, 0.7, 'The side-to-side roll of a step.'],
  lean: ['Forward lean', 0, 2, 0.05, 0.75, 'How far the body leans into a run.'],
  crouch: ['Standing crouch', 0, 0.4, 0.01, 0, 'A permanent knee bend (radians) that lowers the hips.'],
  arms: ['Arm swing', 0, 2, 0.05, 0.8, 'How much the arms swing while moving.'],
  guard: ['Guard (elbows bent)', 0, 1, 0.02, 0, 'Keeps the elbows bent at rest.'],
  landing: ['Landing give', 0, 2.5, 0.05, 1.35, 'How far the knees give when landing.'],
  tuck: ['Jump tuck', 0, 2, 0.05, 0.8, 'How high the knees tuck in the air.'],
  float: ['Float', 0, 1, 0.05, 0, 'A floaty, gliding jump.'],
};
/** The gun hold of both arms (radians; x negative = forward): right / left arm pitch, roll, elbow. */
export const HOLD_FIELDS = {
  rx: ['Right arm forward / back', -2.2, 1, 0.01, -1.45, ''], rz: ['Right arm in / out', -1.2, 1.2, 0.01, 0.5, ''], re: ['Right elbow bend', -2.4, 0.4, 0.01, -0.15, ''],
  lx: ['Left arm forward / back', -2.2, 1, 0.01, -1.4, ''], lz: ['Left arm in / out', -1.2, 1.2, 0.01, -0.8, ''], le: ['Left elbow bend', -2.4, 0.4, 0.01, -0.1, ''],
  // the one-handed hold (no skill ready): right arm only; knight.js should read these into hold.rest.r in place of PISTOL_REST.r
  r1x: ['One-handed: arm forward / back', -2.2, 1, 0.01, -1.45, ''], r1z: ['One-handed: arm in / out', -1.2, 1.2, 0.01, 0.5, ''], r1e: ['One-handed: elbow bend', -2.4, 0.4, 0.01, -0.15, ''],
};
const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Only known numbers inside their bounds survive: { bones: {name: {rx..}}, pose: {...}, style: {...} } (degrees as the editor shows them). */
export function cleanRig(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const bones = {};
  for (const [, list] of BONE_GROUPS) for (const b of list) {
    const o = raw.bones && raw.bones[b]; if (!o || typeof o !== 'object') continue;
    for (const [k, f] of Object.entries(BONE_FIELDS)) { const v = Number(o[k]); if (Number.isFinite(v) && v !== f[4]) (bones[b] ??= {})[k] = clampTo(v, f[1], f[2]); }
  }
  if (Object.keys(bones).length) out.bones = bones;
  for (const [name, fields] of [['pose', POSE_FIELDS], ['style', STYLE_FIELDS], ['hold', HOLD_FIELDS]]) {
    const o = raw[name]; if (!o || typeof o !== 'object') continue; const r = {};
    for (const [k, f] of Object.entries(fields)) { const v = Number(o[k]); if (Number.isFinite(v) && Math.abs(v - f[4]) > 1e-9) r[k] = clampTo(v, f[1], f[2]); }
    if (Object.keys(r).length) out[name] = r;
  }
  return out;
}
