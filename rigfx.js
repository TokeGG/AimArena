// Animation numbers for the rigged characters (1 is as the model moves by default). The Animations page edits these through
// setFx(); the animator reads them every frame with fxNum(). Bounds are the same as MMO's.
const m = (label, hint, min = 0, max = 2.5) => ({ label, hint, min, max });
export const FX_INFO = {
  jump: { title: 'Jumping', fields: {
    legTuck: m('Knees pulled up', 'How high the knees come up in the air (0 keeps the legs hanging, 1 is normal, more pulls them to the chest).'),
    armSwing: m('Arms swing', 'How far the arms swing up with the take-off and out for balance.'),
    landingDip: m('Landing squat', 'How deep the knees give when the feet touch the ground (0 lands stiff).'),
    launch: m('Take-off push', 'How far the legs push out straight and the body stretches when leaving the ground.'),
    hang: m('Body stretch and fold', 'How far the body stretches while going up and folds forward while coming down.'),
    fall: m('Legs reach down', 'How far the legs reach for the ground on the way down.'),
  } },
  locomotion: { title: 'Legs and waist (direction)', fields: {
    legFollow: m('Legs follow the way you go', 'How far the legs turn towards the direction you move in while the upper body keeps facing where you aim (0 keeps the legs pointing the same way as the aim).', 0, 1.5),
    legLimit: m('Leg turn limit', 'The most the legs may turn away from the aim (1 is about 55°). Beyond it the legs side-step instead.', 0, 1.6),
    legTurn: m('Leg turn speed', 'How quickly the legs swing round when you change direction (2 is twice as fast; a slow one trails behind a quick turn).', 0.2, 3),
    waist: m('Waist twist', 'How much of the twist between legs and aim the lower back and chest take (less, and the head and neck take more of it).', 0.2, 1.6),
  } },
  gait: { title: 'Feet on the ground', fields: {
    planting: m('Foot planting', 'How firmly a stepping foot stays where it lands instead of sliding (0 is the old swinging legs, 1 plants the feet).', 0, 1),
    stepLength: m('Step length', 'How long each step is at a given speed (longer steps go slower on the legs, shorter ones are quicker).', 0.5, 1.8),
    lift: m('Foot lift', 'How high the foot is raised between steps.'),
    toeRoll: m('Heel and toe roll', 'How far the foot rolls from heel to toe in each step.'),
    kneeSoft: m('Knee give', 'How much the knees stay soft and the hips sink at each step.'),
    hipBob: m('Hip bounce', 'How much the hips rise in the flight between running steps.'),
  } },
  slope: { title: 'Ramps and steps', fields: {
    footTilt: m('Feet follow the slope', 'How far the feet tilt to lie flat on a ramp.'),
    adjust: m('Legs reach to the ramp', 'How far each leg reaches up or down to meet a ramp or a step.'),
    lean: m('Lean into the slope', 'How far the body leans into a climb and back on a descent.'),
  } },
  turnstep: { title: 'Turning on the spot', fields: {
    angle: m('Turn when aim is this far round', 'How far you must look round before the feet turn to follow (1 is about 50°).', 0.3, 2.5),
    speed: m('Feet turn speed', 'How quickly the feet turn round to face the aim (2 is twice as fast).', 0.3, 3),
    step: m('Little steps', 'How big the little steps are while the feet turn (0 slides them round).'),
  } },
  weapon: { title: 'Weapon hold (on top of the body)', fields: {
    moveBob: m('Gun bobs with the steps', 'How much the gun arm moves up and down with each step while running.'),
    turnLag: m('Gun lags a quick turn', 'How far the gun arm and chest trail behind a quick turn of the aim.'),
    runLower: m('Gun dips at a run', 'How much the gun is lowered a little while running.'),
  } },
  strafe: { title: 'Strafing (sideways)', fields: {
    legReach: m('Side-step reach', 'How far the legs reach out to the side while strafing (0 shuffles on the spot).'),
    roll: m('Body roll', 'How far the body tilts into a sideways run.'),
    turn: m('Hip turn', 'How far the hips turn towards the way you are going.'),
    armSwing: m('Arm swing', 'How much the arms keep swinging while strafing (the front-to-back swing fades with a sidestep).'),
  } },
  backpedal: { title: 'Walking backwards', fields: {
    stride: m('Step length', 'How short the steps are when backing up (2 = much shorter, 0 = the same as walking forward).'),
    knees: m('Knee bend', 'How much the knees stay bent while backing up.'),
    lean: m('Hunch forward', 'How much the body stays leaned over the feet instead of tipping back.'),
    armSwing: m('Arm swing', 'How much the arms swing while backing up.'),
  } },
  land: { title: 'Landing', fields: {
    recover: m('Recovery speed', 'How fast the body straightens up after a landing (2 is twice as fast).', 0.3, 3),
    drop: m('Body drop', 'How far the hips sink when the feet hit the ground.'),
    torso: m('Torso fold', 'How far the back folds forward on a hard landing.'),
    arms: m('Arms swing down', 'How far the arms swing down and forward to balance.'),
  } },
  hurt: { title: 'Getting hit', fields: {
    flinch: m('Flinch size', 'How far the body jolts when a shot lands (0 takes hits without a reaction).'),
    recover: m('Recovery', 'How long the flinch lasts (2 = twice as long, 0.4 = a quick twitch).', 0.3, 3),
    arms: m('Arms fling', 'How far the arms are thrown out by a hit.'),
    stagger: m('Stagger back', 'How far the hips are pushed away from the shot.'),
    knees: m('Knees give', 'How far the knees buckle for a moment when a shot lands.'),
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
    stance: m('Feet apart', 'How wide the feet stand when crouched.'),
    hunch: m('Hunch over', 'How far the back bends forward in the crouch.'),
    lift: m('Foot lift', 'How high the feet come up between steps when crouch-walking.'),
  } },
  running: { title: 'Running', fields: {
    strideScale: m('Stride length', 'How far the legs swing with each step.'),
    armSwing: m('Arm swing', 'How far the arms swing against the legs while moving.'),
    lean: m('Lean into the run', 'How far the body leans forward at speed.'),
    bounce: m('Bounce', 'How much the body rises and falls with each step.'),
  } },
  idle: { title: 'Standing still', fields: {
    breathing: m('Breathing', 'How much the chest rises and falls while idle (0 stands perfectly still).'),
    sway: m('Weight shift', 'How much the body slowly shifts its weight from foot to foot while standing.'),
    look: m('Looking around', 'How much the head slowly turns while standing.'),
  } },
  shoot: { title: 'Shooting recoil', fields: {
    kick: m('Recoil kick', 'How far the gun arm kicks up when a shot goes off (0 holds the gun still).'),
    settle: m('Settle speed', 'How fast the arm comes back down after the kick (2 is twice as fast).', 0.3, 3),
    body: m('Body recoil', 'How far the chest and shoulders rock back with each shot.'),
    head: m('Head jolt', 'How far the head jolts with each shot.'),
    twist: m('Shoulder twist', 'How far the shoulders twist with the kick.'),
    steady: m('Crouch steadiness', 'How much steadier the gun arm is while crouching (0 kicks the same as standing).'),
  } },
  ready: { title: 'Skill ready (two hands)', fields: {
    speed: m('Hand speed', 'How fast the other hand comes up onto the grip when a skill is ready, and lets go again (2 is twice as fast).', 0.3, 3),
    lean: m('Lean into the gun', 'How far the chest leans in and the head lowers over the sights while both hands are on the gun.'),
    sway: m('Hold sway', 'How much the two-handed hold drifts as the shooter breathes (0 holds dead still).'),
  } },
  dead: { title: 'Falling down', fields: {
    speed: m('Fall speed', 'How fast the body goes limp and drops when killed (2 is twice as fast).', 0.3, 3),
    buckle: m('Knees give', 'How far the knees buckle in the first moment of the fall.'),
    flail: m('Arms fling out', 'How far the arms are thrown out as the body goes down.'),
    loll: m('Head drop', 'How far the head falls back as the body goes down.'),
  } },
  attack: { title: 'Melee swings (unused by guns)', fields: {
    swingSpeed: m('Swing speed', '', 0.4, 2.5), armArc: m('Arm swing size', ''), bodyTwist: m('Body twist', ''), hipTurn: m('Hip turn', ''),
    legPlant: m('Foot planting', ''), lunge: m('Lunge forward', ''), lean: m('Lean into the blow', ''),
  } },
};
let values = {};
const BODY_IDS = ['urban', 'tactical', 'raider', 'shadow'];
/** Each soldier keeps its own pistol, first-person hand and muzzle-flash numbers: { id: { gun, gunReady, handR, … } }. `activeBody` is the soldier whose numbers gunNum / handNum read (the one the local player
 *  plays as, or the one being edited). */
let bodyData = {}, activeBody = 'urban';
export const setActiveBody = (id) => { activeBody = BODY_IDS.includes(id) ? id : 'urban'; };
export const getActiveBody = () => activeBody;
/** Install one soldier's saved numbers (its cleaned store). */
export function setBodyNumbers(id, cfg) { const s = (bodyData[id] ||= {}); s.gun = (cfg && cfg.gun) || {}; s.gunReady = (cfg && cfg.gunReady) || {}; s.hands = cfg || {}; }
export const clearBodyNumbers = () => { bodyData = {}; };
const slot = () => (bodyData[activeBody] ||= {});

/** The pistol's numbers (GUN_FIELDS) as saved for the one-handed hold (`v`) and for the skill-ready two-handed hold (`vr`); weapon.js reads the muzzle flash and first-person
 *  numbers, knight.js the hand placement. Each state keeps its own, so an edit in one never changes the other. */
export function setGun(v, vr) { const s = slot(); s.gun = v && typeof v === 'object' ? v : {}; s.gunReady = vr && typeof vr === 'object' ? vr : {}; }
export const getGun = () => slot().gun || {};
export const getGunReady = () => slot().gunReady || {};
const gn = (o, key) => { const v = o[key]; return typeof v === 'number' && Number.isFinite(v) ? v : GUN_FIELDS[key][4]; };
/** A number of the pistol at grip amount `k` (0 = one hand, 1 = both hands): the two states blended, so nothing pops when the other hand comes up. */
export function gunNum(key, k = 0) { const a = gn(getGun(), key); return k > 0 ? a + (gn(getGunReady(), key) - a) * Math.min(1, k) : a; }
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
/** The pistol itself, in the hand (each body has its own): size (1 = as built), nudges in metres, turns in degrees, and where the muzzle flash appears. */
export const GUN_FIELDS = {
  size: ['Pistol size', 0.4, 2.5, 0.01, 1, 'Scales the pistol in the hand.'],
  px: ['Pistol sideways (m)', -0.6, 0.6, 0.002, 0, 'Moves the pistol to the left or right of the palm.'],
  py: ['Pistol up / down (m)', -0.6, 0.6, 0.002, 0, 'Moves the pistol up or down in the palm.'],
  pz: ['Pistol forward / back (m)', -0.6, 0.6, 0.002, 0, 'Moves the pistol along the arm.'],
  rx: ['Pistol tilt up / down (°)', -90, 90, 1, 0, 'Points the muzzle up or down.'],
  ry: ['Pistol turn (°)', -90, 90, 1, 0, 'Turns the muzzle left or right.'],
  rz: ['Pistol roll (°)', -90, 90, 1, 0, 'Rolls the pistol about the barrel.'],
  vsize: ['First-person pistol size', 0.5, 2, 0.01, 1, 'The pistol you see in your own hands (the HUD editor keeps its place on screen).'],
  vpx: ['First-person pistol sideways (m)', -0.1, 0.1, 0.002, 0, 'Moves the pistol in your own hands.'],
  vpy: ['First-person pistol up / down (m)', -0.1, 0.1, 0.002, 0, 'Moves the pistol in your own hands.'],
  vpz: ['First-person pistol forward / back (m)', -0.1, 0.1, 0.002, 0, 'Moves the pistol in your own hands.'],
  vrx: ['First-person pistol tilt (°)', -90, 90, 1, 0, 'Points the pistol up or down in your own hands.'],
  vry: ['First-person pistol turn (°)', -90, 90, 1, 0, 'Turns the pistol left or right in your own hands.'],
  vrz: ['First-person pistol roll (°)', -90, 90, 1, 0, 'Rolls the pistol in your own hands.'],
  fx: ['Muzzle flash sideways (m)', -0.1, 0.1, 0.002, 0, 'Moves the muzzle flash to the left or right.'],
  fy: ['Muzzle flash up / down (m)', -0.1, 0.1, 0.002, 0, 'Moves the muzzle flash up or down.'],
  fz: ['Muzzle flash forward (m)', -0.2, 0.2, 0.002, 0, 'Moves the muzzle flash along the barrel (also moves the first-person flash).'],
};
/** A hand of the first-person viewmodel (right = the shooting hand, left = the support hand), placed relative to the pistol: its own numbers, separate from the pistol's. Also kept for the one-handed
 *  hold and the skill-ready hold separately (handR / handL and handRReady / handLReady); the game blends them as the support hand comes up. */
export const HAND_FIELDS = {
  x: ['Hand sideways (m)', -0.12, 0.12, 0.001, 0, 'Moves the hand (and its arm) left or right along the pistol.'],
  y: ['Hand up / down (m)', -0.12, 0.12, 0.001, 0, 'Moves the hand up or down along the grip.'],
  z: ['Hand forward / back (m)', -0.12, 0.12, 0.001, 0, 'Moves the hand along the barrel.'],
  rx: ['Hand tilt (°)', -90, 90, 1, 0, 'Tips the hand up or down.'],
  ry: ['Hand turn (°)', -90, 90, 1, 0, 'Turns the hand left or right.'],
  rz: ['Hand roll (°)', -90, 90, 1, 0, 'Rolls the hand about the arm.'],
  size: ['Hand size', 0.5, 1.8, 0.01, 1, 'Scales the hand and its arm.'],
  curl: ['Finger curl', -1, 1.5, 0.02, 0, 'How far the fingers wrap round the grip (0 is the default hold).'],
  thumb: ['Thumb curl', -1, 1.5, 0.02, 0, 'How far the thumb folds in (0 is the default hold).'],
};
/** The saved hand numbers of a soldier ({ handR, handL, handRReady, handLReady }), for viewmodel.js. */
export function setHands(v, id = activeBody) { (bodyData[id] ||= {}).hands = v && typeof v === 'object' ? v : {}; }
/** A hand number at grip amount k (0 one-handed, 1 skill ready): side 'r' or 'l'. */
export function handNum(side, key, k = 0) {
  const g = (o) => { const v = o && o[key]; return typeof v === 'number' && Number.isFinite(v) ? v : HAND_FIELDS[key][4]; };
  const hv = slot().hands || {}, a = g(hv[side === 'r' ? 'handR' : 'handL']);
  return k > 0 ? a + (g(hv[side === 'r' ? 'handRReady' : 'handLReady']) - a) * Math.min(1, k) : a;
}
/** Whether this soldier's first-person arms bend (IK) to follow the hand numbers (off by default: the hand and forearm then move and turn as one rigid piece). */
export const fpArmIk = () => !!(((slot().hands || {}).kin || {}).fpIk);
/** One body's own grip offset, added on top of the pistol's placement (so a bulky body can hold it a bit differently). */
export const GRIP_FIELDS = Object.fromEntries(['size', 'px', 'py', 'pz', 'rx', 'ry', 'rz'].map((k) => [k, [GUN_FIELDS[k][0].replace('Pistol', 'Grip'), GUN_FIELDS[k][1], GUN_FIELDS[k][2], GUN_FIELDS[k][3], GUN_FIELDS[k][4], 'This body only. ' + GUN_FIELDS[k][5]]]));

/** Hand targets for the kinetic posing (rigkin.js): the hand's place in metres relative to the shoulder joint in the chest's frame (x left, y up, z forward), its turn in degrees and the elbow hint
 *  (a point, same frame). Where a hand has these numbers it is solved with IK; without them the older arm numbers (HOLD_FIELDS) drive it as before. key: [label, min, max, step, default, hint]. */
export const IK_FIELDS = {
  x: ['Hand left / right (m)', -0.8, 0.8, 0.001, 0, 'Sideways from the shoulder (left of the soldier is positive).'],
  y: ['Hand up / down (m)', -0.8, 0.8, 0.001, 0, 'Up from the shoulder joint.'],
  z: ['Hand forward / back (m)', -0.8, 0.8, 0.001, 0, 'Forward from the shoulder joint.'],
  rx: ['Hand tilt (°)', -180, 180, 1, 0, 'Turns the hand about the side-to-side line.'],
  ry: ['Hand turn (°)', -180, 180, 1, 0, 'Turns the hand about the up line.'],
  rz: ['Hand roll (°)', -180, 180, 1, 0, 'Rolls the hand.'],
  ex: ['Elbow hint sideways (m)', -0.8, 0.8, 0.001, 0, 'Where the elbow points, sideways.'],
  ey: ['Elbow hint up / down (m)', -0.8, 0.8, 0.001, 0, 'Where the elbow points, up or down.'],
  ez: ['Elbow hint forward / back (m)', -0.8, 0.8, 0.001, 0, 'Where the elbow points, forward or back.'],
};
/** The support hand with a skill ready can sit on the pistol (`lk` 1, its x y z rx ry rz are then in the pistol's frame, so it follows the gun) or hang free on the body (`lk` 0). */
export const IK_LOCK_DEFAULT = 1;
/** Foot targets: how far each planted foot is moved from where the walk puts it (metres), and how much the back, the shoulder and the head join in. */
export const FOOT_FIELDS = { x: ['Foot left / right (m)', -0.3, 0.3, 0.001, 0, ''], y: ['Foot up / down (m)', -0.2, 0.4, 0.001, 0, ''], z: ['Foot forward / back (m)', -0.4, 0.4, 0.001, 0, ''] };
export const KIN_FIELDS = {
  torso: ['Back helps a far reach', 0, 1.5, 0.05, 1, 'How far the back leans and twists to help a far reach (0 keeps the back as animated).'],
  shrug: ['Shoulder shrug', 0, 1.5, 0.05, 1, 'How far the shoulder lifts and rolls forward for a far reach.'],
  head: ['Head keeps looking', 0, 1, 0.05, 0.85, 'How much the head keeps looking where it did while the back turns.'],
  fpIk: ['First person: arm follows (IK)', 0, 1, 1, 0, 'Off: a first-person hand moves with its forearm as one piece. On: the arm bends to follow the hand.'],
};

/** Finger numbers (per hand): key -> [label, min, max, step, hint]. i m r p: index, middle, ring and little finger curl; t: thumb curl; o: thumb across the palm; s: spread. */
export const FINGER_FIELDS = {
  i: ['Index finger curl', -0.8, 1.6, 0.02, 'How far the index finger curls round (0 is as modelled, 1 is a tight curl).'],
  m: ['Middle finger curl', -0.8, 1.6, 0.02, 'How far the middle finger curls.'],
  r: ['Ring finger curl', -0.8, 1.6, 0.02, 'How far the ring finger curls.'],
  p: ['Little finger curl', -0.8, 1.6, 0.02, 'How far the little finger curls.'],
  t: ['Thumb curl', -0.6, 1.5, 0.02, 'How far the thumb bends in.'],
  o: ['Thumb across the palm', -1, 1, 0.02, 'Brings the thumb across the palm (opposition) or out to the side.'],
  s: ['Spread between fingers', -1, 1, 0.02, 'Fans the fingers apart (negative squeezes them together).'],
};
/** Grip presets: [label, numbers]. */
export const GRIP_PRESETS = {
  relaxed: ['Relaxed', { i: 0.25, m: 0.3, r: 0.35, p: 0.4, t: 0.15, o: 0.1, s: 0.05 }],
  pistol: ['Pistol grip', { i: 0.3, m: 0.98, r: 1.04, p: 1.06, t: 0.3, o: 0.3, s: 0 }],
  trigger: ['Trigger finger extended', { i: -0.25, m: 0.98, r: 1.04, p: 1.06, t: 0.3, o: 0.3, s: 0 }],
  cup: ['Two-hand cup', { i: 0.95, m: 1.0, r: 1.05, p: 1.05, t: 0.45, o: 0.45, s: 0 }],
  fist: ['Fist', { i: 1.35, m: 1.4, r: 1.4, p: 1.4, t: 0.9, o: 0.5, s: -0.2 }],
  open: ['Open', { i: -0.4, m: -0.4, r: -0.4, p: -0.4, t: -0.3, o: -0.5, s: 0.7 }],
};
/** The numbers a hand has before anyone edits it: the shooting hand holds the pistol grip, the free hand is relaxed, and the support hand cups the grip when a skill is ready. */
export const FINGER_DEFAULT = {
  rest: { r: GRIP_PRESETS.pistol[1], l: GRIP_PRESETS.relaxed[1] },
  ready: { r: GRIP_PRESETS.pistol[1], l: GRIP_PRESETS.cup[1] },
};
/** How much more closed a body's own glove is at rest (the Raider's hands are modelled as fists): added to every curl so 'relaxed' still looks relaxed. */
export const FINGER_BIAS = { raider: -0.55 };

const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** The hand targets, foot targets, finger numbers and the kinetic options of one state, inside their bounds ({ ik, fingers, kin }). */
function cleanKin(raw, state) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const ik = {};
  for (const h of ['r', 'l']) {
    const o = raw.ik && raw.ik[h]; if (!o || typeof o !== 'object') continue;
    if (![o.x, o.y, o.z].every((v) => typeof v === 'number' && Number.isFinite(v))) continue; // a hand target needs its place
    const r = {}; for (const [k, f] of Object.entries(IK_FIELDS)) { const v = Number(o[k]); if (Number.isFinite(v) && (['x', 'y', 'z'].includes(k) || Math.abs(v - f[4]) > 1e-9)) r[k] = clampTo(v, f[1], f[2]); }
    if (h === 'l' && o.lk === 0) r.lk = 0;
    ik[h] = r;
  }
  for (const h of ['fr', 'fl']) { const o = raw.ik && raw.ik[h]; if (!o || typeof o !== 'object') continue; const r = {}; for (const [k, f] of Object.entries(FOOT_FIELDS)) { const v = Number(o[k]); if (Number.isFinite(v) && Math.abs(v) > 1e-9) r[k] = clampTo(v, f[1], f[2]); } if (Object.keys(r).length) ik[h] = r; }
  if (Object.keys(ik).length) out.ik = ik;
  const fingers = {};
  for (const h of ['r', 'l']) {
    const o = raw.fingers && raw.fingers[h]; if (!o || typeof o !== 'object') continue; const d = FINGER_DEFAULT[state][h], r = {};
    for (const [k, f] of Object.entries(FINGER_FIELDS)) { const v = Number(o[k]); if (Number.isFinite(v) && Math.abs(v - d[k]) > 1e-9) r[k] = clampTo(v, f[1], f[2]); }
    if (Object.keys(r).length) fingers[h] = r;
  }
  if (Object.keys(fingers).length) out.fingers = fingers;
  if (state === 'rest') { const kin = {}; for (const [k, f] of Object.entries(KIN_FIELDS)) { const v = Number(raw.kin && raw.kin[k]); if (Number.isFinite(v) && Math.abs(v - f[4]) > 1e-9) kin[k] = clampTo(v, f[1], f[2]); } if (Object.keys(kin).length) out.kin = kin; }
  return out;
}
/** A hand's finger numbers with the defaults of its state filled in. */
export function fingerNums(store, state, hand) { const d = FINGER_DEFAULT[state][hand], o = (store && store.fingers && store.fingers[hand]) || {}; const r = {}; for (const k of Object.keys(FINGER_FIELDS)) r[k] = typeof o[k] === 'number' ? o[k] : d[k]; return r; }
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
  for (const [name, fields] of [['pose', POSE_FIELDS], ['style', STYLE_FIELDS], ['hold', HOLD_FIELDS], ['gun', GUN_FIELDS], ['gunReady', GUN_FIELDS], ['handR', HAND_FIELDS], ['handL', HAND_FIELDS], ['handRReady', HAND_FIELDS], ['handLReady', HAND_FIELDS], ['grip', GRIP_FIELDS]]) {
    const o = raw[name]; if (!o || typeof o !== 'object') continue; const r = {};
    for (const [k, f] of Object.entries(fields)) { const v = Number(o[k]); if (Number.isFinite(v) && Math.abs(v - f[4]) > 1e-9) r[k] = clampTo(v, f[1], f[2]); }
    if (Object.keys(r).length) out[name] = r;
  }
  { const k = cleanKin(raw, 'rest'); for (const n of ['ik', 'fingers', 'kin']) if (k[n]) out[n] = k[n]; }
  // the skill-ready (two-handed) state's own body-part, grip, hand-target and finger numbers
  if (raw.ready && typeof raw.ready === 'object' && !raw._inner) { const rr = cleanRig({ bones: raw.ready.bones, grip: raw.ready.grip, _inner: true }); const o = {}; if (rr.bones) o.bones = rr.bones; if (rr.grip) o.grip = rr.grip; const k = cleanKin(raw.ready, 'ready'); if (k.ik) o.ik = k.ik; if (k.fingers) o.fingers = k.fingers; if (Object.keys(o).length) out.ready = o; }
  return out;
}
/** Older saves had one set of body-part, grip and pistol numbers for every pose. Give the skill-ready state a copy of them once, so both states start the same and are independent from then on. */
export function migrateAnim(raw) {
  if (!raw || typeof raw !== 'object' || raw.v3) return raw;
  const out = JSON.parse(JSON.stringify(raw)); const one = (o) => { if (!o || typeof o !== 'object' || o.ready) return; const r = {}; if (o.bones) r.bones = JSON.parse(JSON.stringify(o.bones)); if (o.grip) r.grip = JSON.parse(JSON.stringify(o.grip)); if (Object.keys(r).length) o.ready = r; };
  if (!raw.v2) { one(out); for (const l of Object.values(out.looks || {})) one(l); if (out.gun && !out.gunReady) out.gunReady = JSON.parse(JSON.stringify(out.gun)); }
  // v3: the pistol, first-person hand and flash numbers were shared by every soldier; now each soldier has its own copy (so an edit changes only the soldier being edited)
  const shared = {}; for (const k of PER_BODY_KEYS) if (out[k]) shared[k] = out[k];
  if (Object.keys(shared).length) { out.looks ||= {}; for (const id of BODY_IDS.slice(1)) { const l = (out.looks[id] ||= {}); for (const [k, v] of Object.entries(shared)) if (!l[k]) l[k] = JSON.parse(JSON.stringify(v)); } }
  out.v2 = 1; out.v3 = 1; return out;
}
/** The numbers each soldier owns on its own (besides its body parts, pose, style, hold and grip). */
export const PER_BODY_KEYS = ['gun', 'gunReady', 'handR', 'handL', 'handRReady', 'handLReady'];
