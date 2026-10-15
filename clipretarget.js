// Retargeting animation clips onto Aim's soldiers, the maths (three.js only for quaternions and the skeleton, so a test can run it in Node).
//
// Two halves:
//   1. sampleClip: a loaded source (a Mixamo "FBX without skin" or a .glb: a skeleton with an AnimationClip) is played at 30 fps and, for every bone whose name is one of ours
//      (clipdata.js canonicalOf), the bone's WORLD turn since the rest pose is measured and written in the character's own frame (x = its left, y = up, z = forward, found from
//      the hips / thighs / head so a rig exported lying down or facing another way still lands upright). Bones the source has between ours (Mixamo's Spine1) fold into the
//      next one, since world turns add up. The hips' movement is measured in leg lengths, so a tall or tiny source rig gives the same motion. Root motion is split off here:
//      a looping clip has its drift taken out (and its speed recorded for speed matching), a one-shot keeps its travel from the first frame.
//   2. ClipRig: on a RigAnimator's bones, the same world turn is put on the soldier's rest pose, bone by bone from the hips down: local = parent^-1 * (turn of the parent)^-1 *
//      (turn of the bone) * parent * rest, which is the convention RigAnimator uses for its own motion, so the two can be blended bone by bone. Mirroring swaps the left and
//      right bones and flips the turn across the left-right plane.
import * as THREE from 'three';
import { CLIP_BONES, canonicalOf, twinOf, packQuats, unpackQuats, packVec3, unpackVec3 } from './clipdata.js';

const Q = THREE.Quaternion, V = THREE.Vector3;
const _a = new Q(), _b = new Q(), _c = new Q();

// ------------------------------------------------------------------------------------------------ the source
/** The first object of each canonical bone name in a source scene. */
export function sourceBones(root) {
  const out = {};
  root.traverse((o) => {
    if (!(o.isBone || o.isObject3D) || o.isMesh || o.isSkinnedMesh) return;
    const c = canonicalOf(o.name || '');
    if (c && (!out[c] || (o.isBone && !out[c].isBone))) out[c] = o;
  });
  return out;
}
const wpos = (o, v = new V()) => o.getWorldPosition(v);
const wquat = (o, q = new Q()) => o.getWorldQuaternion(q);

/** Which way the source faces: a basis (quaternion Bq) taking the character's frame (x left, y up, z forward) to the source's world. Null when the hips, thighs and head cannot say. */
export function characterFrame(b) {
  if (!b.hips || !b.thigh_l || !b.thigh_r) return null;
  const left = wpos(b.thigh_l).sub(wpos(b.thigh_r));
  const top = b.head || b.neck || b.chest || b.spine;
  const up = top ? wpos(top).sub(wpos(b.hips)) : new V(0, 1, 0);
  if (left.lengthSq() < 1e-12 || up.lengthSq() < 1e-12) return null;
  const X = left.normalize(), Z = new V().crossVectors(X, up).normalize(), Y = new V().crossVectors(Z, X).normalize();
  return new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}
const legLength = (b) => {
  const one = (s) => (b['thigh_' + s] && b['shin_' + s] && b['foot_' + s] ? wpos(b['thigh_' + s]).distanceTo(wpos(b['shin_' + s])) + wpos(b['shin_' + s]).distanceTo(wpos(b['foot_' + s])) : 0);
  const l = one('l'), r = one('r');
  return l && r ? (l + r) / 2 : l || r || 0;
};
const angleBetween = (qa, i, qb, j) => { const d = Math.abs(qa[i] * qb[j] + qa[i + 1] * qb[j + 1] + qa[i + 2] * qb[j + 2] + qa[i + 3] * qb[j + 3]); return 2 * Math.acos(Math.min(1, d)); };

/**
 * Play `animClip` on `root` (a freshly loaded source standing in its rest pose) at `fps` and measure it. Returns the clip as a plain object (see clipdata.js validateClip) or throws a
 * readable message. `opts.name` is the clip's name.
 */
export function sampleClip(root, animClip, opts = {}) {
  const fps = opts.fps || 30;
  root.updateMatrixWorld(true);
  const bones = sourceBones(root), names = CLIP_BONES.filter((n) => bones[n]);
  if (names.length < 6 || !bones.hips) throw new Error(`Only ${names.length} of the bones matched ours (need hips, spine, arms and legs). Is this a humanoid skeleton?`);
  const Bq = characterFrame(bones);
  if (!Bq) throw new Error('Could not tell which way the skeleton faces (it needs hips, both thighs and a head).');
  const BqInv = Bq.clone().invert();
  const ll = legLength(bones);
  if (!(ll > 0)) throw new Error('The skeleton has no legs to measure it by.');
  const restQ = names.map((n) => wquat(bones[n])), restInv = restQ.map((q) => q.clone().invert());
  const hipRest = wpos(bones.hips);
  const dur = Math.max(1 / fps, animClip.duration || 0);
  const N = Math.max(2, Math.round(dur * fps) + 1);
  if (N > 1800) throw new Error(`That clip is too long (${(dur).toFixed(1)} s; at most ${(1800 / fps) | 0} s).`);
  const mixer = new THREE.AnimationMixer(root);
  const act = mixer.clipAction(animClip).setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; act.play(); // (clamped: the last frame stays posed instead of snapping back to rest)
  const qs = names.map(() => new Float32Array(N * 4)), hp = new Float32Array(N * 3), tmp = new V();
  for (let f = 0; f < N; f++) {
    mixer.setTime(Math.min(dur, f / fps));
    root.updateMatrixWorld(true);
    names.forEach((n, k) => {
      // the bone's turn since rest, in the world, then in the character's frame
      _a.copy(wquat(bones[n], _b)).multiply(restInv[k]);
      _c.copy(BqInv).multiply(_a).multiply(Bq);
      qs[k][f * 4] = _c.x; qs[k][f * 4 + 1] = _c.y; qs[k][f * 4 + 2] = _c.z; qs[k][f * 4 + 3] = _c.w;
    });
    tmp.copy(wpos(bones.hips)).sub(hipRest).applyQuaternion(BqInv).multiplyScalar(1 / ll);
    hp[f * 3] = tmp.x; hp[f * 3 + 1] = tmp.y; hp[f * 3 + 2] = tmp.z;
  }
  mixer.stopAllAction(); mixer.uncacheRoot(root);
  // keep every bone's turn on one side of the sphere (so a blend never goes the long way)
  qs.forEach((q) => { for (let f = 1; f < N; f++) { const i = f * 4, j = i - 4; if (q[i] * q[j] + q[i + 1] * q[j + 1] + q[i + 2] * q[j + 2] + q[i + 3] * q[j + 3] < 0) for (let k = 0; k < 4; k++) q[i + k] = -q[i + k]; } });
  // a loop is a clip whose last pose is its first (Mixamo repeats the first frame at the end): then the last frame is dropped. Otherwise it is a one-shot
  let used = N, loop = false, sum = 0, mx = 0;
  names.forEach((_, k) => { const g = angleBetween(qs[k], 0, qs[k], (N - 1) * 4); sum += g; mx = Math.max(mx, g); });
  const hipGap = Math.hypot(hp[(N - 1) * 3 + 1] - hp[1]);
  if (N >= 8 && sum / names.length < 0.07 && mx < 0.25 && hipGap < 0.05) { loop = true; used = N - 1; }
  // root motion: how far the hips travel over one pass, then (loop) taken out and (one-shot) measured from the first frame
  const T = (N - 1) / fps;
  const driftX = hp[(N - 1) * 3] - hp[0], driftZ = hp[(N - 1) * 3 + 2] - hp[2];
  const rootSpeed = loop ? Math.hypot(driftX, driftZ) / T : 0;
  const mean = [0, 0];
  if (loop) {
    for (let f = 0; f < used; f++) { const k = f / (N - 1); hp[f * 3] -= driftX * k; hp[f * 3 + 2] -= driftZ * k; mean[0] += hp[f * 3] / used; mean[1] += hp[f * 3 + 2] / used; }
    for (let f = 0; f < used; f++) { hp[f * 3] -= mean[0]; hp[f * 3 + 2] -= mean[1]; }
  } else {
    const x0 = hp[0], z0 = hp[2];
    for (let f = 0; f < used; f++) { hp[f * 3] -= x0; hp[f * 3 + 2] -= z0; }
  }
  const bonesOut = {};
  names.forEach((n, k) => { bonesOut[n] = packQuats(qs[k].subarray(0, used * 4)); });
  // the hips' own height rises and falls with the step; the rest pose is not the clip's standing height, so keep y as measured
  const hips = packVec3(hp.subarray(0, used * 3));
  return { v: 1, name: opts.name || 'Clip', fps, frames: used, loop, rootSpeed, legLen: Math.round(ll * 1e4) / 1e4, seam: 0, bones: bonesOut, hips };
}

// ------------------------------------------------------------------------------------------------ a clip, ready to play
/**
 * Decode a validated clip. `wantLoop`: the slot loops it; a clip that is not seamless gets its tail blended into its head so the wrap shows no jump.
 * Returns { frames, fps, dur, loop, rootSpeed, q: { bone: Float32Array }, hp: Float32Array | null }.
 */
export function compileClip(c, wantLoop = c.loop) {
  const N = c.frames, q = {};
  for (const [n, d] of Object.entries(c.bones)) q[n] = unpackQuats(d, N);
  let hp = c.hips ? unpackVec3(c.hips.data, c.hips.scale, N) : null;
  let frames = N;
  if (wantLoop && !c.loop && N >= 8) { // blend the last k frames into the first k so the wrap is smooth: new frame i (< k) = slerp(old M + i, old i, i / k), and the clip is M = N - k frames long
    const k = Math.max(2, Math.min(Math.floor(N / 3), c.seam || Math.round(c.fps * 0.25))), M = N - k;
    for (const arr of Object.values(q)) {
      for (let i = 0; i < k; i++) {
        const t = i / k, a = (M + i) * 4, b = i * 4;
        _a.set(arr[a], arr[a + 1], arr[a + 2], arr[a + 3]); _b.set(arr[b], arr[b + 1], arr[b + 2], arr[b + 3]);
        if (_a.dot(_b) < 0) _b.set(-_b.x, -_b.y, -_b.z, -_b.w);
        _a.slerp(_b, t); arr[b] = _a.x; arr[b + 1] = _a.y; arr[b + 2] = _a.z; arr[b + 3] = _a.w;
      }
    }
    if (hp) for (let i = 0; i < k; i++) for (let j = 0; j < 3; j++) hp[i * 3 + j] = hp[(M + i) * 3 + j] * (1 - i / k) + hp[i * 3 + j] * (i / k);
    frames = M;
    for (const n of Object.keys(q)) q[n] = q[n].subarray(0, M * 4);
    if (hp) {
      hp = hp.subarray(0, M * 3);
      // a one-shot's travel is not a loop's: take the drift out of the kept part so the wrap does not jump
      const dx = hp[(M - 1) * 3] - hp[0], dz = hp[(M - 1) * 3 + 2] - hp[2];
      hp = Float32Array.from(hp); for (let f = 0; f < M; f++) { hp[f * 3] -= dx * (f / (M - 1)); hp[f * 3 + 2] -= dz * (f / (M - 1)); }
    }
  }
  const loop = wantLoop;
  return { frames, fps: c.fps, dur: loop ? frames / c.fps : (frames - 1) / c.fps, loop, rootSpeed: c.rootSpeed || 0, legLen: c.legLen || 1, q, hp, names: Object.keys(q) };
}

/** Where a time falls in a compiled clip: the two frames and the share between them. Out is { i0, i1, a, end }. */
export function frameAt(c, t, out) {
  const N = c.frames;
  if (c.loop) { const u = ((t % c.dur) + c.dur) % c.dur, f = u * c.fps; out.i0 = Math.floor(f) % N; out.i1 = (out.i0 + 1) % N; out.a = f - Math.floor(f); out.end = false; }
  else { const f = Math.max(0, Math.min(N - 1, t * c.fps)); out.i0 = Math.min(N - 1, Math.floor(f)); out.i1 = Math.min(N - 1, out.i0 + 1); out.a = f - out.i0; out.end = t >= c.dur; }
  return out;
}
const _fr = { i0: 0, i1: 0, a: 0, end: false };
function qAt(arr, fr, out) {
  const a = fr.i0 * 4, b = fr.i1 * 4, k = fr.a;
  let x = arr[a], y = arr[a + 1], z = arr[a + 2], w = arr[a + 3];
  let x2 = arr[b], y2 = arr[b + 1], z2 = arr[b + 2], w2 = arr[b + 3];
  if (x * x2 + y * y2 + z * z2 + w * w2 < 0) { x2 = -x2; y2 = -y2; z2 = -z2; w2 = -w2; }
  return out.set(x + (x2 - x) * k, y + (y2 - y) * k, z + (z2 - z) * k, w + (w2 - w) * k).normalize();
}

/** Mirror a turn across the left-right plane (x): the axis' y and z flip. */
export const mirrorQ = (q) => q.set(q.x, -q.y, -q.z, q.w);

// ------------------------------------------------------------------------------------------------ onto the soldier
/**
 * A clip applied to a RigAnimator's bones. Built once per body from the animator (its bones, their rest rotations and their parents' rest world rotations).
 * `pose(clip, t, opts)` fills `local[i]` (the bone's local rotation for the clip's moment), `has[i]` and `hips` (the hips' offset in the bone's parent space).
 */
export class ClipRig {
  constructor(anim) {
    this.anim = anim;
    const list = anim.bones;
    this.names = anim.names || null;
    this.n = list.length;
    this.local = list.map(() => new Q());
    this.world = list.map(() => new Q());
    this.has = new Array(this.n).fill(false);
    this.hips = new V();
    // each bone's nearest ancestor among the animator's bones (the one whose turn is already carried)
    this.anc = list.map((b) => { for (let p = b.parent; p; p = p.parent) { const k = list.indexOf(p); if (k >= 0) return k; } return -1; });
    this.legLen = anim.legs ? anim.legs[0].l1 + anim.legs[0].l2 : 0.9;
  }
  /** Bone names in animator order, set by whoever owns the animator (RIG_BONES). */
  setNames(names) { this.names = names; return this; }
  pose(clip, t, opts = {}) {
    const mirror = !!opts.mirror, fr = frameAt(clip, t, _fr), an = this.anim, names = this.names;
    for (let i = 0; i < this.n; i++) {
      const nm = names[i], src = mirror ? twinOf(nm) : nm, arr = clip.q[src];
      this.has[i] = !!arr;
      if (arr) { qAt(arr, fr, this.world[i]); if (mirror) mirrorQ(this.world[i]); }
      else if (this.anc[i] >= 0) this.world[i].copy(this.world[this.anc[i]]); // a bone the clip does not move turns with its parent
      else this.world[i].identity();
      // the bone's turn on top of its parent's: parent^-1 * own
      const a = this.anc[i];
      if (a >= 0) _a.copy(this.world[a]).invert().multiply(this.world[i]); else _a.copy(this.world[i]);
      this.local[i].copy(an.parentQInv[i]).multiply(_a).multiply(an.parentQ[i]).multiply(an.restQ[i]);
    }
    // hips travel: leg lengths -> the soldier's own units, put into the hips' parent space
    this.hips.set(0, 0, 0);
    if (clip.hp) {
      const i0 = fr.i0 * 3, i1 = fr.i1 * 3, k = fr.a, s = this.legLen * (opts.scale ?? 1);
      let x = clip.hp[i0] + (clip.hp[i1] - clip.hp[i0]) * k, y = clip.hp[i0 + 1] + (clip.hp[i1 + 1] - clip.hp[i0 + 1]) * k, z = clip.hp[i0 + 2] + (clip.hp[i1 + 2] - clip.hp[i0 + 2]) * k;
      if (mirror) x = -x;
      if (!clip.loop && !opts.rootMotion) { x = 0; z = 0; }
      this.hips.set(x * s, y * s, z * s).applyQuaternion(an.parentQInv[0]);
    }
    return this;
  }
}
