// What devs chose in the dev panel and everyone then sees and hears: a custom body model, a custom gun model (.glb files),
// custom sounds and the knight's animation numbers. All of it is optional: with nothing chosen the built-in knight, rifle and
// synthesized sounds are used. Models and sounds load in the background; `assetVer` changes when something new is ready so the
// game rebuilds the characters and the gun.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { SOUND_CATALOG, playSteps, soundIdOf } from './soundcat.js';

export const state = { items: [], active: { body: null, gun: null, sounds: {} }, anim: {} };
export let assetVer = 0;
const models = new Map(); // id -> THREE.Group (parsed, shared source)
const loading = new Set();
const buffers = new Map(); // sound id -> AudioBuffer
const raw = new Map(); // sound id -> ArrayBuffer (decoded once an AudioContext exists)

const loader = new GLTFLoader();
const bump = () => { assetVer++; };
export const bumpAssetVer = bump;

async function loadModel(id) {
  if (models.has(id) || loading.has(id)) return;
  loading.add(id);
  try {
    const buf = await (await fetch(`/api/asset/${id}`)).arrayBuffer();
    const gltf = await new Promise((ok, no) => loader.parse(buf, '', ok, no));
    gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    models.set(id, gltf.scene);
    bump();
  } catch (e) { models.set(id, null); } // broken file: fall back to the built-in model
  loading.delete(id);
}
async function loadSound(id, actx) {
  if (!id || buffers.has(id) || !actx) return;
  try {
    if (!raw.has(id)) raw.set(id, await (await fetch(`/api/asset/${id}`)).arrayBuffer());
    buffers.set(id, await actx.decodeAudioData(raw.get(id).slice(0)));
  } catch { buffers.set(id, null); }
}

/** Fetch the chosen assets (call at start and whenever the dev panel saves). `actx` is optional: sounds decode when audio exists. */
export async function loadAssets(actx) {
  try {
    const j = await (await fetch('/api/assets', { cache: 'no-store' })).json();
    if (!j || !j.ok) return state;
    state.items = j.items || []; state.active = j.active || { body: null, gun: null, sounds: {} }; state.anim = j.anim || {};
    for (const slot of ['body', 'gun']) if (state.active[slot]) loadModel(state.active[slot].id);
    if (actx) for (const s of Object.values(state.active.sounds || {})) loadSound(s.id, actx);
  } catch { /* offline: built-ins */ }
  bump();
  return state;
}
export async function ensureSounds(actx) { for (const s of Object.values(state.active.sounds || {})) await loadSound(s.id, actx); }

/** Place a loaded model: scaled so its `axis` size is `size` (height for the body, length for the gun), feet or centre at the origin,
 * then the dev's own offsets and turns on top. Used by the game and by the dev panel's preview, so both agree. */
export function fitModel(src, a, kind) {
  const m = cloneSkinned(src);
  const box = new THREE.Box3().setFromObject(m);
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const inner = new THREE.Group();
  inner.add(m);
  const base = kind === 'body' ? 1.8 / Math.max(0.001, size.y) : 1.1 / Math.max(0.001, Math.max(size.x, size.y, size.z));
  m.scale.setScalar(base);
  m.position.set(-ctr.x * base, kind === 'body' ? -box.min.y * base : -ctr.y * base, -ctr.z * base);
  const outer = new THREE.Group();
  outer.add(inner);
  inner.scale.setScalar(a.scale);
  inner.rotation.set(THREE.MathUtils.degToRad(a.pitch || 0), THREE.MathUtils.degToRad(180 + (a.yaw || 0)), THREE.MathUtils.degToRad(a.roll || 0), 'YXZ'); // glTF faces +Z, Aim's soldiers face -Z
  inner.position.set(a.x || 0, a.y || 0, a.z || 0);
  outer.userData.size = size.clone().multiplyScalar(base * a.scale);
  return outer;
}

/** A custom body (or null while loading / none chosen). */
export function customBody() {
  const a = state.active.body; const src = a && models.get(a.id);
  if (!src) return null;
  const g = new THREE.Group(); g.name = 'character'; g.add(fitModel(src, a, 'body')); g.userData.custom = true;
  return g;
}
/** A custom gun with a muzzle flash, or null. Barrel along -Z like the built-in rifle. */
export function customGun(withFlash) {
  const a = state.active.gun; const src = a && models.get(a.id);
  if (!src) return null;
  const root = new THREE.Group();
  const fit = fitModel(src, a, 'gun');
  root.add(fit);
  if (withFlash) {
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }));
    flash.position.set(0, 0, -(fit.userData.size.z / 2 + 0.05));
    flash.visible = false; root.add(flash); root.userData.flash = flash;
  }
  return root;
}
export const hasCustomBody = () => !!(state.active.body && models.get(state.active.body.id));
export const hasCustomGun = () => !!(state.active.gun && models.get(state.active.gun.id));

/** Play the dev's sound for an event; true when the event was handled (the built-in synthesized sound is then skipped).
 *  A sound entry is { id?: uploaded file, vol, pitch, off }: `off` silences it, a file replaces it, and a changed volume or pitch plays the built-in recipe (soundcat.js) that way. */
export function customSfx(ev, actx, dest, gain = 1) {
  const s = state.active.sounds && state.active.sounds[ev];
  if (!s || !actx || !dest) return false;
  if (s.off) return true;
  const vol = (s.vol ?? 1) * gain, pitch = s.pitch ?? 1;
  const buf = s.id ? buffers.get(s.id) : null;
  if (buf) {
    const src = actx.createBufferSource(), g = actx.createGain();
    src.buffer = buf; src.playbackRate.value = pitch; g.gain.value = vol; src.connect(g).connect(dest); src.start();
    return true;
  }
  if (s.id) return false; // the file is still loading: the built-in plays
  const cat = SOUND_CATALOG[ev];
  if (!cat || (vol === gain && pitch === 1)) return false;
  playSteps(cat.steps, actx, dest, { vol, pitch }); return true;
}
/** Wraps the game's synthesized sound table so the dev's volume, pitch, on/off and replacement files apply to every sound that has an entry. */
export function wrapSfx(SFX, play) {
  for (const [id, c] of Object.entries(SOUND_CATALOG)) {
    const orig = c.sfx && SFX[c.sfx]; if (!orig || orig.wrapped) continue;
    const f = (...a) => { if (!play(id, typeof a[0] === 'number' && id === 'shot' ? a[0] : 1)) orig(...a); }; f.wrapped = true; SFX[c.sfx] = f;
  }
}
let gated = false;
/** Called at the top of an effect event: plays the dev's sound for it and mutes the built-in beeps of that event for this call (see soundMuted). */
export function gateSfx(ev, play) {
  const id = soundIdOf(ev); if (!id) return;
  const s = state.active.sounds && state.active.sounds[id]; if (!s) return;
  if (play(id, 1)) { gated = true; queueMicrotask(() => { gated = false; }); }
}
export const soundMuted = () => gated;
/** Preview helpers for the dev panel. */
export function previewModel(a, kind) { const src = models.get(a.id); return src ? fitModel(src, a, kind) : null; }
export async function preloadModel(id) { await loadModel(id); return models.get(id) || null; }
export async function previewSound(id, vol, actx, dest, pitch = 1) {
  await loadSound(id, actx); const buf = buffers.get(id); if (!buf) return false;
  const src = actx.createBufferSource(), g = actx.createGain(); src.buffer = buf; src.playbackRate.value = pitch; g.gain.value = vol; src.connect(g).connect(dest || actx.destination); src.start(); return true;
}
/** The decoded samples of an uploaded sound (for the loudness picture), or null. */
export async function soundSamples(id, actx) { await loadSound(id, actx); const b = buffers.get(id); return b ? { data: b.getChannelData(0), rate: b.sampleRate } : null; }
