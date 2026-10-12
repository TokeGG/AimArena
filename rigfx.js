// Animation numbers for the rigged characters (1 is as the model moves by default). The Animations page edits these through
// setFx(); the animator reads them every frame with fxNum(). Bounds are the same as MMO's.
const m = (label, hint, min = 0, max = 2.5) => ({ label, hint, min, max });
export const FX_INFO = {
  jump: { title: 'Jumping', fields: {
    legTuck: m('Knees pulled up', 'How high the knees come up in the air (0 keeps the legs hanging, 1 is normal, more pulls them to the chest).'),
    armSwing: m('Arms swing', 'How far the arms swing up with the take-off and out for balance.'),
    landingDip: m('Landing squat', 'How deep the knees give when the feet touch the ground (0 lands stiff).'),
  } },
  running: { title: 'Running and walking', fields: {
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
