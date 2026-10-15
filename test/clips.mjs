// Animation clips: the retarget maths on a made-up Mixamo-style skeleton (a known turn on a source bone lands on the right bone of ours, mirrored, root motion stripped, any scale
// or facing), the compact clip format and its strict checks, slot choice and fallback, the animator playing a clip, and the server round trip (upload, serve, power, delete, commit).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as THREE from 'three';
import { RigAnimator, RIG_BONES } from '../rigpose.js';
import { setFx } from '../rigfx.js';
import { sampleClip, compileClip, ClipRig, mirrorQ } from '../clipretarget.js';
import { ClipLayer, setClipSlots, putClip, slotWish, forgetClips, clipsActive } from '../clipplay.js';
import { validateClip, detectSlot, canonicalOf, checkSourceHead, checkSourceName, cleanClipSlots, packQuats, SLOTS, CLIP_LIMITS } from '../clipdata.js';
import { DEV_POWERS } from '../devpowers.js';
import { pathKind } from '../ghcommit.js';

const near = (a, b, e = 1e-2, m = '') => assert.ok(Math.abs(a - b) < e, `${m} ${a} vs ${b}`);
const qAngle = (q) => 2 * Math.acos(Math.min(1, Math.abs(q.w)));
// ---------------------------------------------------------------- a Mixamo-named source skeleton, in cm, optionally lying in another frame
function source({ scale = 1, rotY = 0, rotX = 0 } = {}) {
  const root = new THREE.Group(); root.rotation.set(rotX, rotY, 0); root.scale.setScalar(scale);
  const b = {}; const mk = (n, parent, x, y, z) => { const o = new THREE.Bone(); o.name = 'mixamorig' + n; o.position.set(x, y, z); parent.add(o); b[n] = o; return o; };
  const hips = mk('Hips', root, 0, 1, 0), sp = mk('Spine', hips, 0, 0.15, 0), sp1 = mk('Spine1', sp, 0, 0.1, 0), sp2 = mk('Spine2', sp1, 0, 0.1, 0), nk = mk('Neck', sp2, 0, 0.2, 0); mk('Head', nk, 0, 0.1, 0);
  for (const [s, x] of [['Left', 0.2], ['Right', -0.2]]) {
    const sh = mk(s + 'Shoulder', sp2, x * 0.4, 0.15, 0), ua = mk(s + 'Arm', sh, x * 0.5, 0, 0), fa = mk(s + 'ForeArm', ua, 0, -0.3, 0); mk(s + 'Hand', fa, 0, -0.25, 0);
    const th = mk(s + 'UpLeg', hips, x * 0.5, -0.05, 0), sn = mk(s + 'Leg', th, 0, -0.45, 0), ft = mk(s + 'Foot', sn, 0, -0.45, 0); mk(s + 'ToeBase', ft, 0, -0.05, 0.1);
  }
  root.updateMatrixWorld(true);
  return { root, b };
}
const qt = (name, times, quats) => new THREE.QuaternionKeyframeTrack(`mixamorig${name}.quaternion`, times, quats.flatMap((q) => q.toArray()));
const axisQ = (ax, a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...ax), a);
const I = new THREE.Quaternion();
// a clip that raises the left arm about its local z (0 -> 0.5 -> 0 rad), bends the middle spine bone and walks the hips 0.9 forward over a second
const makeClip = () => new THREE.AnimationClip('t', 1, [qt('LeftArm', [0, 0.5, 1], [I, axisQ([0, 0, 1], 0.5), I]), qt('Spine1', [0, 0.5, 1], [I, axisQ([1, 0, 0], 0.3), I]),
  new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, 1], [0, 1, 0, 0, 1, 0.9])]);

// ---------------------------------------------------------------- our skeleton (the same made-up one the animator test uses)
function target() {
  const bones = {}, root = new THREE.Object3D();
  const mk = (n, parent, x, y, z) => { const b = new THREE.Bone(); b.name = n; b.position.set(x, y, z); (parent || root).add(b); bones[n] = b; return b; };
  const hips = mk('hips', null, 0, 1, 0), spine = mk('spine', hips, 0, 0.15, 0), chest = mk('chest', spine, 0, 0.2, 0), neck = mk('neck', chest, 0, 0.25, 0); mk('head', neck, 0, 0.1, 0);
  for (const [s, x] of [['l', 0.2], ['r', -0.2]]) {
    const sh = mk('shoulder_' + s, chest, x * 0.4, 0.2, 0), ua = mk('upperarm_' + s, sh, x * 0.5, 0, 0), fa = mk('forearm_' + s, ua, 0, -0.3, 0); mk('hand_' + s, fa, 0, -0.25, 0);
    const th = mk('thigh_' + s, hips, x * 0.5, -0.05, 0), sn = mk('shin_' + s, th, 0, -0.45, 0); mk('foot_' + s, sn, 0, -0.45, 0);
  }
  root.updateMatrixWorld(true);
  const a = new RigAnimator(bones, { armRest: -0.1, elbow: 0.12, stride: 0.55, style: {} });
  return { bones, a, root };
}
const toJson = (opts) => { const s = source(opts); const j = sampleClip(s.root, makeClip(), { name: 'Arm raise' }); const v = validateClip(j); assert.ok(!v.error, v.error); return v.clip; };

// 1. a bone's turn lands on the right bone, whatever the source's size or facing; Spine1 folds into the chest; root motion is stripped and measured
for (const opts of [{}, { scale: 100 }, { scale: 100, rotY: Math.PI / 2 }, { scale: 0.5, rotY: Math.PI }, { rotX: -Math.PI / 2 }]) {
  const c = toJson(opts), comp = compileClip(c, true);
  assert.equal(c.loop, true, 'first pose = last pose is a loop'); near(c.rootSpeed, 1 / 1, 0.06, 'root speed in leg lengths per second: 0.9 travelled over 0.9 of leg length');
  const T = target(), rig = new ClipRig(T.a).setNames(RIG_BONES);
  rig.pose(comp, 0.5, {});
  const bone = (n) => rig.local[RIG_BONES.indexOf(n)];
  near(qAngle(bone('upperarm_l')), 0.5, 0.02, JSON.stringify(opts)); near(Math.abs(bone('upperarm_l').z), Math.sin(0.25), 0.02, 'about its z axis');
  near(qAngle(bone('chest')), 0.3, 0.02, 'Spine1 turn arrives on the chest'); near(qAngle(bone('spine')), 0, 0.02);
  near(qAngle(bone('upperarm_r')), 0, 0.02, 'the other arm does not move'); near(qAngle(bone('thigh_l')), 0, 0.02);
  near(Math.abs(rig.hips.z), 0, 0.02, 'root motion stripped: the hips stay on the spot'); rig.pose(comp, 0.0, {}); near(rig.hips.y, 0, 0.1);
  // mirrored: the left arm's clip drives the right arm, roll flipped
  rig.pose(comp, 0.5, { mirror: true });
  near(qAngle(bone('upperarm_r')), 0.5, 0.02); near(bone('upperarm_r').z, -Math.sign(rig.local[RIG_BONES.indexOf('upperarm_l')].z || 1) * Math.abs(bone('upperarm_r').z), 0.02); near(qAngle(bone('upperarm_l')), 0, 0.02, 'mirrored: left stays');
}
{ const q = axisQ([0, 0, 1], 0.5), m = mirrorQ(q.clone()); near(m.z, -q.z, 1e-9); const x = mirrorQ(axisQ([1, 0, 0], 0.4)); near(x.x, Math.sin(0.2), 1e-9, 'a pitch is the same on both sides'); }
// a one-shot keeps its travel only when asked
{
  const s = source(); const one = new THREE.AnimationClip('d', 1, [qt('LeftArm', [0, 1], [I, axisQ([0, 0, 1], 1)]), new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, 1], [0, 1, 0, 0, 0.5, 0.9])]);
  const c = validateClip(sampleClip(s.root, one)).clip; assert.equal(c.loop, false); const comp = compileClip(c, false);
  const rig = new ClipRig(target().a).setNames(RIG_BONES); rig.pose(comp, 1, {}); near(rig.hips.z, 0, 1e-6); near(rig.hips.y, -0.5, 0.05, 'the height still drops');
  rig.pose(comp, 1, { rootMotion: true }); assert.ok(rig.hips.z > 0.5, 'root motion kept on request');
  // looping a one-shot: the wrap is smooth (no jump between the last and the first frame)
  const lp = compileClip(c, true); const a = new ClipRig(target().a).setNames(RIG_BONES); a.pose(lp, lp.dur - 1 / 60, {}); const A = a.local[RIG_BONES.indexOf('upperarm_l')].clone(); a.pose(lp, 0, {}); assert.ok(A.angleTo(a.local[RIG_BONES.indexOf('upperarm_l')]) < 0.35, 'seamless wrap');
}
// bones that cannot be matched are named, and a non-skeleton is refused
assert.throws(() => sampleClip(new THREE.Group(), makeClip()), /matched|bones/);
for (const [n, c] of [['mixamorig:LeftUpLeg', 'thigh_l'], ['mixamorigRightForeArm', 'forearm_r'], ['Bip001 R Hand', 'hand_r'], ['upperarm.L', 'upperarm_l'], ['mixamorig:Spine2', 'chest'], ['LeftToeBase', 'toe_l'], ['mixamorigLeftHandIndex1', null], ['Armature', null]]) assert.equal(canonicalOf(n), c, n);

// 2. file names -> slots; checks on what comes in
const names = { 'Idle.fbx': 'idle', 'Standing Idle.fbx': 'idle', 'Walking.fbx': 'walk', 'Running.fbx': 'run', 'Left Strafe Walking.fbx': 'strafe_l', 'Right Strafe.fbx': 'strafe_r', 'Walking Backwards.fbx': 'backpedal', 'Running Backward.fbx': 'backpedal',
  'Crouch Idle.fbx': 'crouch_idle', 'Crouched Walking.fbx': 'crouch_walk', 'Jump.fbx': 'jump_air', 'Jump Start.fbx': 'jump_start', 'Hard Landing.fbx': 'jump_land', 'Hit Reaction.fbx': 'hit_front', 'Hit Reaction Back.fbx': 'hit_back', 'Dying.fbx': 'death',
  'Left Turn.fbx': 'turn_l', 'Run Forward Left.glb': 'diag_fl', 'Run Backward Right.glb': 'diag_br', 'Rifle Aiming Idle.fbx': 'ready_idle', 'banana.fbx': '' };
for (const [f, s] of Object.entries(names)) assert.equal(detectSlot(f), s, f);
const hdr = (s) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.alloc(40)]);
assert.equal(checkSourceHead(Buffer.from('Kaydara FBX Binary  \0\x1a\0' + 'x'.repeat(30), 'latin1')), '');
{ const g = Buffer.alloc(40); g.write('glTF', 0); g.writeUInt32LE(2, 4); assert.equal(checkSourceHead(g), ''); g.writeUInt32LE(1, 4); assert.match(checkSourceHead(g), /version 2/); }
for (const bad of ['<script>alert(1)</script>', '; Kaydara FBX ASCII', 'MZ\x90\0', 'PK\x03\x04']) assert.notEqual(checkSourceHead(hdr(bad)), '', bad);
assert.notEqual(checkSourceName('evil.js'), ''); assert.notEqual(checkSourceName('a.fbx.exe'), ''); assert.notEqual(checkSourceName('../x.fbx'), ''); assert.equal(checkSourceName('Walking.FBX'), '');
const good = toJson({});
const mut = (f) => { const c = JSON.parse(JSON.stringify(good)); f(c); return validateClip(c); };
assert.ok(!validateClip(good).error);
for (const [label, f, re] of [['bone name', (c) => { c.bones['<script>'] = c.bones.hips; }, /not a bone/], ['version', (c) => { c.v = 2; }, /version/], ['frames', (c) => { c.frames = 99999; }, /frames/], ['short data', (c) => { c.bones.hips = c.bones.hips.slice(8); }, /frames|valid/],
  ['not base64', (c) => { c.bones.hips = '<img onerror=x>'; }, /valid/], ['too few bones', (c) => { c.bones = { hips: c.bones.hips }; }, /bones matched/], ['fps', (c) => { c.fps = 5000; }, /frame rate/], ['hips', (c) => { c.hips.data = 'AAAA'; }, /hips/], ['array', (c) => { c.bones = []; }, /no bones/]]) { const r = mut(f); assert.ok(r.error && re.test(r.error), `${label}: ${r.error}`); }
{ const r = mut((c) => { c.name = '<b onclick=x>Evil</b>'; c.extra = 'x'; }); assert.ok(!r.error); assert.ok(!/[<>=]/.test(r.clip.name) && !('extra' in r.clip), 'unknown keys and markup are dropped'); }
assert.equal(validateClip(null).error, 'That is not a clip.');
// slot settings stay in bounds and only name real slots and clips
{ const c = cleanClipSlots({ idle: { id: 'c0123456789', blend: 99, speed: 0, mask: 'bad', mirror: true, bodies: ['urban', 'x'] }, nope: { id: 'c0123456789' }, run: { id: '../x' }, walk: { id: 'cabcdefabcd' } }, new Set(['c0123456789']));
  assert.deepEqual(c, { idle: { id: 'c0123456789', blend: 1.5, speed: 0.25, mirror: true, bodies: ['urban'] } }); }

// 3. which slot a state calls for
const W = (o) => slotWish({ vf: 0, vs: 0, spd: 0, air: 0, ...o });
assert.deepEqual(W({}), ['idle']); assert.deepEqual(W({ ready: true }), ['ready_idle', 'idle']); assert.deepEqual(W({ crouch: true }), ['crouch_idle', 'idle']);
assert.deepEqual(W({ spd: 7, vf: 7 }), ['run', 'walk']); assert.deepEqual(W({ spd: 3, vf: 3 }), ['walk', 'run']); assert.deepEqual(W({ spd: 5, vs: 5 }), ['strafe_l']); assert.deepEqual(W({ spd: 5, vs: -5 }), ['strafe_r']);
assert.deepEqual(W({ spd: 6, vf: 4.2, vs: -4.2 }).slice(0, 1), ['diag_fr']); assert.deepEqual(W({ spd: 4, vf: -2.8, vs: 2.8 }), ['diag_bl', 'backpedal']); assert.deepEqual(W({ spd: 3, vf: -3 }), ['backpedal']);
assert.deepEqual(W({ spd: 2, vf: 2, crouch: true }), ['crouch_walk']); assert.deepEqual(W({ air: 0.5 }), ['jump_air']); assert.deepEqual(W({ dead: true, air: 1 }), ['death']); assert.equal(W({ yawRate: 3 })[0], 'turn_l'); assert.equal(W({ yawRate: -3 })[0], 'turn_r');
for (const s of SLOTS) assert.ok(s.label && s.group && ['loop', 'once', 'over'].includes(s.kind));

// 4. the animator plays a clip; an empty slot falls back to the procedural motion
setFx({});
const runBody = (setup, frames = 30, st = {}) => {
  const T = target(); const a = T.a; const L = new ClipLayer(a, 'urban', 1);
  const base = { phase: 0, move: 0, casting: false, time: 0, dt: 1 / 60, vf: 0, vs: 0, swing: -1, hand: 0, air: 0, dead: false, recoil: 0 };
  for (let k = 0; k < frames; k++) { const p = { ...base, time: k / 60 }; a.update(p); if (setup) { L.update({ vf: 0, vs: 0, spd: 0, air: 0, ...st }, 1 / 60); L.apply(); } }
  return { T, a, L, q: (n) => T.bones[n].quaternion.clone() };
};
forgetClips(); setClipSlots({});
const plain = runBody(false), none = runBody(true);
assert.equal(clipsActive(), false); assert.equal(none.L.shown, ''); assert.ok(plain.q('upperarm_l').angleTo(none.q('upperarm_l')) < 1e-6, 'no clips: the procedural pose is untouched');
putClip('c1111111111', good); putClip('c2222222222', { ...good, name: 'Other' });
setClipSlots({ idle: { id: 'c1111111111' }, crouch_walk: { id: 'c3333333333' } }); // the second id never arrives
assert.equal(clipsActive(), true);
const withClip = runBody(true, 60); // a second of idle: the arm clip is at its top at 0.5 s and back at 1 s; compare at a known moment instead
assert.equal(withClip.L.shown, 'idle');
{ const x = runBody(true, 31); const comp = compileClip(good, true), rig = new ClipRig(x.T.a).setNames(RIG_BONES); rig.pose(comp, x.L.tracks[0].t, {});
  assert.ok(x.q('upperarm_l').angleTo(rig.local[RIG_BONES.indexOf('upperarm_l')]) < 0.02, 'the whole-body clip drives the arm'); assert.ok(x.q('upperarm_l').angleTo(plain.q('upperarm_l')) > 0.05, 'and it is not the procedural pose'); }
assert.equal(runBody(true, 20, { crouch: true, spd: 2 }).L.shown, '', 'a slot whose clip failed to load falls back to procedural');
assert.equal(runBody(true, 20, { spd: 7, vf: 7 }).L.shown, '', 'an empty slot (run) is procedural');
// masks: legs only leaves the arms procedural
setClipSlots({ idle: { id: 'c1111111111', mask: 'lower' } });
{ const x = runBody(true, 40); assert.ok(x.q('upperarm_l').angleTo(plain.q('upperarm_l')) < 0.35, 'arms keep the procedural pose under a legs-only mask (up to the settling of the extra frames)'); }
setClipSlots({ idle: { id: 'c1111111111', bodies: ['raider'] } }); assert.equal(runBody(true, 20).L.shown, '', 'a slot for another body is skipped');
// weight and blend: half weight sits between; a new slot fades in over the blend time
setClipSlots({ idle: { id: 'c1111111111', weight: 0.5 }, walk: { id: 'c2222222222', blend: 0.5 } });
{ const x = runBody(true, 31, {}); assert.ok(x.L.tracks[0].w >= 0.99); const T = target(), L = new ClipLayer(T.a, 'urban', 1);
  for (let k = 0; k < 10; k++) { T.a.update({ phase: 0, move: 0, casting: false, time: k / 60, dt: 1 / 60, vf: 0, vs: 0, swing: -1, hand: 0, air: 0, dead: false, recoil: 0 }); L.update({ vf: 0, vs: 0, spd: 0, air: 0 }, 1 / 60); }
  for (let k = 0; k < 6; k++) L.update({ vf: 3, vs: 0, spd: 3, air: 0 }, 1 / 60);
  assert.equal(L.shown, 'walk'); const nw = L.tracks[L.tracks.length - 1].w; assert.ok(nw > 0.1 && nw < 0.9, 'fading in: ' + nw); assert.ok(L.tracks.length === 2, 'the old slot is still fading out'); for (let k = 0; k < 60; k++) L.update({ vf: 3, vs: 0, spd: 3, air: 0 }, 1 / 60); assert.equal(L.tracks.length, 1); }
// hits lay over the locomotion for their length only
setClipSlots({ hit_front: { id: 'c1111111111' } });
{ const T = target(), L = new ClipLayer(T.a, 'urban', 1); L.update({ vf: 0, vs: 0, spd: 0, air: 0, hurtAge: 0.1, hurtFrom: 1 }, 1 / 60); assert.ok(L.over && L.over.w > 0.5); L.update({ vf: 0, vs: 0, spd: 0, air: 0, hurtAge: 5, hurtFrom: 1 }, 1 / 60); assert.equal(L.over, null); }
setClipSlots({}); forgetClips();
assert.ok(DEV_POWERS.some((p) => p.id === 'clips' && p.on), 'a clips power, on by default, with a deny toggle');
assert.equal(pathKind('data/clips/c0123456789.json'), 'clip'); assert.equal(pathKind('data/clips/../x.json'), ''); assert.equal(pathKind('data/clips/evil.js'), ''); assert.equal(pathKind('data/live/clips.json'), 'json');

// 5. the server round trip
const port = 4500 + Math.floor(Math.random() * 300), ddir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimclip-'));
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: ddir, OWNER_USERS: 'boss', ADMIN_KEY: 'test-admin-key-123', GITHUB_TOKEN: '' }, stdio: 'ignore' });
try {
  const B = `http://127.0.0.1:${port}`;
  const j = async (p, b, tk) => { const r = await fetch(B + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(tk ? { Authorization: 'Bearer ' + tk } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/tuning'); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const tok = async (n) => (await j('/api/signup', { username: n, password: 'passw0rd!x' })).token;
  const boss = await tok('boss'), devy = await tok('devy'), plain = await tok('plainy');
  assert.ok((await j('/api/admin/dev', { username: 'devy', on: true }, boss)).ok);
  const head = Buffer.from('Kaydara FBX Binary  \0\x1a\0' + 'x'.repeat(30), 'latin1').toString('base64');
  const up = (tk, o = {}) => j('/api/admin/clip', { name: 'Idle', file: 'Idle.fbx', head, clip: good, ...o }, tk);
  assert.equal((await up(plain)).s, 401); assert.equal((await up(null)).s, 401);
  let r = await up(boss, { name: 'Idle' }); assert.ok(r.ok && /^c[0-9a-f]{10}$/.test(r.item.id) && r.item.frames === good.frames, JSON.stringify(r)); const id = r.item.id;
  // refused: bad magic, bad name, bad clip, oversize
  assert.equal((await up(boss, { head: Buffer.from('<script>alert(1)</script>' + ' '.repeat(30)).toString('base64') })).s, 400);
  assert.equal((await up(boss, { file: 'evil.js' })).s, 400); assert.equal((await up(boss, { file: 'a.fbx.html' })).s, 400);
  assert.equal((await up(boss, { clip: { ...good, bones: { ...good.bones, evil: 'AAAA' } } })).s, 400);
  assert.equal((await up(boss, { clip: 'x' })).s, 400);
  const big = await fetch(B + '/api/admin/clip', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + boss }, body: JSON.stringify({ file: 'a.fbx', head, clip: { ...good, pad: 'x'.repeat(CLIP_LIMITS.bytes * 2) } }) }).catch(() => ({ status: 0 })); assert.notEqual(big.status, 200, 'oversize body refused');
  // served from the safe path only, as JSON
  const f = await fetch(B + `/uploads/clip/${id}.json`); assert.equal(f.status, 200); assert.match(f.headers.get('content-type'), /json/); assert.equal(validateClip(await f.json()).error, undefined);
  for (const u of [`/uploads/clip/${id}.js`, '/uploads/clip/c0000000000.json', `/uploads/clip/..%2fserver.js`, '/uploads/clip/../server.js', `/uploads/clip/${id}.json/../../server.js`]) assert.notEqual((await fetch(B + u)).status, 200, u);
  assert.equal((await fetch(B + '/clipretarget.js')).status, 200); assert.equal((await fetch(B + '/clipui.js')).status, 200);
  // slots: saved with the animation numbers, public to players, a gone clip is dropped
  const slots = { idle: { id, mask: 'nogun', blend: 0.3 }, walk: { id: 'cdeadbeef00' } };
  r = await j('/api/admin/assets/active', { active: {}, anim: { clips: slots } }, boss); assert.ok(r.ok && r.anim.clips.idle.mask === 'nogun' && !r.anim.clips.walk, JSON.stringify(r.anim));
  assert.equal((await j('/api/assets')).anim.clips.idle.id, id);
  // powers: a dev has it by default; denied -> no upload, no list, and the slots stay as they were
  assert.equal((await up(devy)).ok, true);
  await j('/api/admin/dev', { username: 'devy', powers: ['deny:clips'] }, boss);
  assert.equal((await up(devy)).s, 403); assert.equal((await j('/api/admin/clips', null, devy)).s, 403);
  r = await j('/api/admin/assets/active', { active: {}, anim: { clips: {} } }, devy); assert.equal(r.s, 200); assert.equal((await j('/api/assets')).anim.clips.idle.id, id, 'a dev without the power cannot change the slots');
  await j('/api/admin/dev', { username: 'devy', powers: [] }, boss);
  // the commit list carries the clips
  const st = await j('/api/admin/commit', null, boss); assert.ok(st.kinds.some((k) => k.id === 'clips'));
  r = await j('/api/admin/commit', { kinds: ['clips'] }, boss); assert.ok(r.files.includes(`data/clips/${id}.json`) && r.files.includes('data/live/clips.json'), JSON.stringify(r.files));
  // the limit and delete: slots using it go back to procedural
  r = await j('/api/admin/clips', null, boss); assert.equal(r.items.length, 2);
  r = await j('/api/admin/clip/delete', { id }, boss); assert.ok(r.ok && !(r.anim.clips || {}).idle); assert.equal((await fetch(B + `/uploads/clip/${id}.json`)).status, 404);
  assert.equal((await j('/api/admin/clip/delete', { id }, boss)).s, 404);
  for (let i = 0; i < CLIP_LIMITS.total; i++) { r = await up(boss, { name: 'c' + i }); if (!r.ok) break; }
  assert.equal(r.s, 400); assert.match(r.error, /Up to 60/);
} finally { srv.kill(); await new Promise((r) => setTimeout(r, 400)); try { fs.rmSync(ddir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the temp folder goes with the OS */ } }
console.log('clips ok');
