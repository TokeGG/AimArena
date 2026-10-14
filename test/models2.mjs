// Tests for the Models / Animations / Sounds pages' data: pistol and grip numbers, per-sound volume / pitch / off, undo history, change list,
// copy / paste / mirror, and the check of an uploaded rigged model. Run: node test/models2.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanAnim, cleanActive, SOUND_EVENTS, FX_BOUNDS } from '../devdata.js';
import { cleanRig, GUN_FIELDS } from '../rigfx.js';
import { SOUND_CATALOG, SOUND_GROUPS, soundIdOf, stepsLength } from '../soundcat.js';
import { describe, resetPistol, resetAll, makeHistory, changeList, copyBody, pasteBody, mirrorPart, mirrorAll, applyToAll, resetBody, bodyStore, inspectModel, BODY_IDS } from '../modeledit.js';

// pistol / grip numbers survive inside their bounds, defaults are dropped
const a = cleanAnim({ gun: { size: 9, px: 0.01, fz: 0.05, bogus: 1, ry: 0 }, grip: { pz: -0.02, size: 1 }, looks: { raider: { grip: { px: 0.03 } } } });
assert.deepEqual(a.gun, { size: 2.5, px: 0.01, fz: 0.05 }); assert.deepEqual(a.grip, { pz: -0.02 }); assert.deepEqual(a.looks.raider.grip, { px: 0.03 });
// new motions: shooting recoil, skill ready, falling down
assert.ok(FX_BOUNDS.shoot.kick && FX_BOUNDS.ready.speed && FX_BOUNDS.dead.speed);
assert.deepEqual(cleanAnim({ fx: { shoot: { kick: 9, settle: 0.1 }, dead: { speed: 2 } } }).fx, { shoot: { kick: 2.5, settle: 0.3 }, dead: { speed: 2 } });
// every sound in the catalog can be edited; volume / pitch / off without a file are kept, an unknown file is not
assert.ok(SOUND_EVENTS.length >= 30 && SOUND_EVENTS.every((id) => SOUND_CATALOG[id].group && SOUND_GROUPS.includes(SOUND_CATALOG[id].group) && SOUND_CATALOG[id].steps.length && stepsLength(SOUND_CATALOG[id].steps) > 0.05));
const ids = new Map([['s1', 'sound'], ['m1', 'model']]);
const act = cleanActive({ sounds: { shot: { vol: 0.5, pitch: 9 }, kill: { off: true }, hit: { id: 'm1' }, dash: { id: 's1', vol: 1, pitch: 1 }, heal: { vol: 1 }, bogus: { off: true } } }, ids);
assert.deepEqual(act.sounds.shot, { vol: 0.5, pitch: 4 }); assert.deepEqual(act.sounds.kill, { vol: 1, off: true }); assert.equal(act.sounds.hit, undefined); assert.equal(act.sounds.dash.id, 's1'); assert.equal(act.sounds.heal, undefined); assert.equal(act.sounds.bogus, undefined);
assert.equal(soundIdOf({ k: 'spell', s: 'nova' }), 'nova'); assert.equal(soundIdOf({ k: 'spell', s: 'shockwave' }), 'skill_hit'); assert.equal(soundIdOf({ k: 'spell', s: 'dash' }), ''); assert.equal(soundIdOf({ k: 'kill' }), '');

// undo history
const anim = { bones: { head: { rx: 5 } } }; const h = makeHistory(anim);
anim.bones.head.rx = 20; assert.ok(h.commit('Edit head')); assert.ok(!h.commit('same')); anim.pose = { stride: 0.7 }; h.commit('pose');
assert.ok(h.undo()); assert.equal(anim.pose, undefined); assert.ok(h.undo()); assert.equal(anim.bones.head.rx, 5); assert.ok(!h.undo()); assert.ok(h.redo()); assert.equal(anim.bones.head.rx, 20);
// change list and revert
const saved = { bones: { head: { rx: 5 } }, looks: { raider: { style: { lean: 1 } } } };
const now = { bones: { head: { rx: 7 }, chest: { ry: 3 } }, gun: { size: 1.2 } };
const ch = changeList(saved, now); assert.equal(ch.length, 4); assert.ok(ch.some((c) => /Right|Head/.test(c.what) || /Head/.test(c.what)));
for (const c of ch) c.revert(); assert.deepEqual(JSON.parse(JSON.stringify(now)), { bones: { head: { rx: 5 } }, looks: { raider: { style: { lean: 1 } } } });
// copy / paste / apply to all / mirror / reset
const d = { bones: { upperarm_l: { rx: 10, ry: 4, size: 1.2 } }, hold: { rx: -1 }, looks: {} };
const clip = copyBody(d, 'urban', ['bones']); pasteBody(d, 'raider', clip, ['bones']); assert.equal(d.looks.raider.bones.upperarm_l.rx, 10);
applyToAll(d, 'urban', ['hold']); for (const id of BODY_IDS) assert.equal(bodyStore(d, id).hold.rx, -1);
assert.ok(mirrorPart(d, 'urban', 'upperarm_l')); assert.deepEqual(d.bones.upperarm_r, { rx: 10, ry: -4, size: 1.2 });
resetBody(d, 'raider'); assert.equal(d.looks.raider, undefined); assert.equal(mirrorAll(d, 'urban', 'l'), 1);
// the built-in soldiers pass the rig check; a plain file does not
for (const f of ['ct-urban', 't-raider']) { const r = inspectModel(fs.readFileSync(new URL(`../models/${f}.pak`, import.meta.url)).buffer.slice(0)); assert.ok(r.ok && r.rigged && r.bones === 19, f); }
assert.equal(inspectModel(new Uint8Array(40).buffer).ok, false);
// first-person hands: per hand, per state, inside their bounds
const hands = cleanAnim({ handR: { x: 0.5, curl: 2, bogus: 1, ry: 0 }, handLReady: { size: 0.1, thumb: -3 } });
assert.deepEqual(hands.handR, { x: 0.12, curl: 1.5 }); assert.deepEqual(hands.handLReady, { size: 0.5, thumb: -1 });
assert.equal(describe(['handRReady', 'curl']).who, 'Right hand (first person)');
// the pistol's first-person numbers and the hand numbers all reset with the pistol / everything
const ra = { gun: { vsize: 1.2, px: 0.01 }, handR: { x: 0.01 }, gunReady: { px: 0.02 } }; resetPistol(ra); assert.deepEqual(ra.gun, { vsize: 1.2 }); assert.ok(ra.handR); resetAll(ra); assert.equal(ra.handR, undefined);
console.log('models2: ok');
