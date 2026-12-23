// What the gods throw, and the power that burns on their weapons. The hit itself is instant and the same for everyone (game.js decides it); this file only draws it.
// Everything is a camera-facing ribbon between two points, drawn by one shader with a style per god:
// 0 lightning (Zeus), 1 water (Poseidon), 2 light (Athena), 3 fire (Ares), 4 soul fire (Hades), 5 moonlight (Artemis).
import * as THREE from 'three';
import { fx, spawn, M, CLOUDS, CLOUD_GLSL } from './firefx.js';

export const GODS = ['zeus', 'poseidon', 'athena', 'ares', 'hades', 'artemis'];
export const styleOf = (god) => Math.max(0, GODS.indexOf(god));
const ARROW_SPEED = 170, SPEED = 330; // metres a second: across the arena in under a tenth of a second, so the picture never lags behind the hit
const LIFE = [0.26, 0.6, 0.42, 0.62, 0.7, 0.45]; // how long the trail hangs in the air
const WIDTH = [0.6, 0.36, 0.34, 0.42, 0.42, 0.42]; // half width of the ribbon (metres); most of it is glow
// Your own shot, seen by you: you look almost straight down it, so all its light would pile up on what you aim at. It is slim and gone in a moment, and fades towards the crosshair (uMine). Others see it in full.
const MINE = { life: [0.42, 0.36, 0.4, 0.36, 0.34, 0.4], width: [0.3, 0.55, 0.5, 0.45, 0.45, 0.5], amp: 0.22 };
const SEG = 72;

const VERT = `
${CLOUD_GLSL}
attribute vec2 aSt; // along 0..1, across -1..1
uniform vec3 uA, uB; uniform float uTime, uAge, uWidth, uSeed, uAmp, uHeld, uLen, uThin, uSpd, uMine; uniform int uStyle;
varying float vS, vYw, vW, vD, vTau, vPast, vNear;
float h1(float n) { return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453); }
float jag(float x) { float i = floor(x), f = x - i; return mix(h1(i), h1(i + 1.0), f) * 2.0 - 1.0; }
void main() {
  vS = aSt.x;
  vec3 a = (modelMatrix * vec4(uA, 1.0)).xyz, b = (modelMatrix * vec4(uB, 1.0)).xyz;
  vec3 dir = normalize(b - a), p = mix(a, b, vS);
  vD = vS * uLen; vTau = uHeld > 0.5 ? 0.0 : uAge - vD / uSpd;
  vec3 u = normalize(abs(dir.y) < 0.9 ? cross(dir, vec3(0.0, 1.0, 0.0)) : cross(dir, vec3(1.0, 0.0, 0.0))), v = cross(dir, u);
  float sc = length(modelMatrix[0].xyz), w = uWidth * sc;
  if (uStyle == 0) { // lightning: a jagged path that jumps to a new shape many times a second
    float k = floor(uTime * (uHeld > 0.5 ? 18.0 : 26.0)) * 7.31, pin = pow(sin(3.14159 * clamp(vS, 0.0, 1.0)), 0.45);
    float f = uHeld > 0.5 ? 26.0 : 1.0;
    p += (u * (jag(vD * 1.15 * f + k) + 0.6 * jag(vD * 3.1 * f + k + 9.0)) + v * (jag(vD * 1.15 * f + k + 40.0) + 0.6 * jag(vD * 3.1 * f + k + 71.0))) * uAmp * sc * pin;
  } else if (uHeld < 0.5) {
    float t = max(vTau, 0.0);
    if (uStyle == 1) p.y -= t * t * 1.9;                                          // water falls
    if (uStyle == 3) p.y += t * 0.5;                                              // fire rises
    if (uStyle == 4) p += (u * sin(vD * 1.7 + uSeed * 6.0) + v * cos(vD * 1.3 + uSeed * 9.0)) * t * 0.42; // the dead do not fly straight
    w *= uStyle == 3 || uStyle == 4 ? 0.55 + t * 1.5 : 1.0;
  }
  float near = distance(cameraPosition, p); vNear = 1.0;
  if (uHeld < 0.5) { // thin where it leaves the hand, so it never covers the aim; and never wider on the screen than three metres away: a shot that hits you or passes your head would be a sheet over half the picture
    w *= min(mix(1.0, mix(0.22, 1.0, smoothstep(0.0, 5.0, vD)), uThin), clamp(near / 3.0, 0.0, 1.0)); vNear = smoothstep(0.1, 0.8, near);
    if (uMine > 0.5) { float off = length(cross(normalize(p - cameraPosition), normalize(b - cameraPosition))); vNear *= mix(0.1, 1.0, smoothstep(0.015, 0.09, off)); } // about one to five degrees off the crosshair
  }
  vec3 side = cross(dir, cameraPosition - p); side = length(side) < 1e-5 ? u : normalize(side);
  p += side * aSt.y * w; vW = w; vYw = aSt.y * w; // (divided again for every dot: a ribbon that gets wider would otherwise bend at each of its pieces)
  vPast = pastClouds(p);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = `
precision highp float;
uniform vec3 uCol; uniform float uTime, uAge, uLife, uSeed, uHeld, uGain, uLen; uniform int uStyle;
varying float vS, vYw, vW, vD, vTau, vPast, vNear;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { return n2(p) * 0.55 + n2(p * 2.1 + 3.7) * 0.3 + n2(p * 4.3 + 9.1) * 0.15; }
void main() {
  float y = vYw / max(vW, 1e-6), ay = abs(y), t = max(vTau, 0.0), k = t / uLife, a = 0.0; vec3 c = uCol;
  if (uHeld < 0.5 && vTau < 0.0) discard;
  float head = uHeld > 0.5 ? 0.0 : smoothstep(0.014, 0.0, t); // the first metres behind the tip
  if (uStyle == 0) {
    float core = smoothstep(0.075, 0.02, ay), halo = exp(-ay * 6.0) * 0.75 + exp(-ay * 2.4) * 0.22;
    float fl = uHeld > 0.5 ? 0.55 + 0.45 * h2(vec2(floor(uTime * 18.0), uSeed)) : (1.0 - smoothstep(0.25, 1.0, k)) * (0.55 + 0.45 * h2(vec2(floor(uTime * 30.0), uSeed)));
    a = (core + halo) * fl; c = mix(uCol, vec3(1.0), core);
  } else if (uStyle == 1) {
    float ph = vD * (uHeld > 0.5 ? 26.0 : 2.4) - uTime * 9.0, amp = uHeld > 0.5 ? 0.55 : 0.16 + 0.34 * smoothstep(0.0, 0.12, t);
    float s1 = exp(-pow((y - sin(ph) * amp) * 9.0, 2.0)), s2 = exp(-pow((y + sin(ph) * amp) * 9.0, 2.0));
    float front = 0.55 + 0.45 * step(0.0, cos(ph)), foam = smoothstep(0.62, 0.9, n2(vec2(vD * 7.0 - uTime * 5.0, y * 5.0 + uSeed)));
    float body = exp(-ay * ay * 26.0) * (1.0 - smoothstep(0.0, 0.16, t));
    float strands = max(s1 * front, s2 * (1.55 - front)); float drop = smoothstep(k * 1.15, k * 1.15 + 0.25, n2(vec2(vD * 3.0, y * 3.0 + uSeed * 7.0)) + 0.12);
    a = (strands * 0.85 + body * 0.9 + foam * exp(-ay * 3.0) * 0.45) * (uHeld > 0.5 ? 0.75 : drop * (1.0 - k)); c = mix(uCol * 0.75, vec3(0.92, 1.0, 1.0), clamp(foam * 0.8 + body * 0.55 + pow(strands, 5.0) * 0.6, 0.0, 1.0));
  } else if (uStyle == 2) {
    float core = exp(-ay * 22.0) * 1.3, glow = exp(-ay * 5.0) * 0.55, tip = head * exp(-ay * 4.0) * 2.0;
    float motes = smoothstep(0.86, 0.97, n2(vec2(vD * 9.0, y * 6.0 + t * 7.0 + uSeed * 5.0))) * (1.0 - ay);
    float fade = uHeld > 0.5 ? 0.8 + 0.2 * sin(uTime * 5.0 + vS * 9.0) : 1.0;
    a = (core * exp(-t * 8.0) + glow * exp(-t * 7.0) + tip + motes * smoothstep(0.0, 0.1, t) * (1.0 - k)) * fade; c = mix(uCol, vec3(1.0, 0.98, 0.9), clamp(core + tip * 0.7, 0.0, 1.0));
  } else if (uStyle == 3) {
    vec2 q = uHeld > 0.5 ? vec2(vS * 3.2 - uTime * 2.6, y * 1.3 + uSeed) : vec2(vD * 1.1 + uTime * 2.4, y * 1.6 - t * 3.0 + uSeed);
    float n = fbm(q * 1.7), edge = uHeld > 0.5 ? mix(0.95, 0.15, vS) * smoothstep(0.0, 0.12, vS) : 1.0 - k;
    float f = smoothstep(0.0, 0.62, n * edge * 1.9 - ay * 1.05 + (uHeld > 0.5 ? -0.16 : -0.08 - k * 0.5)); float hot = smoothstep(0.3, 1.0, f) * (1.0 - k * 1.7);
    a = f * 0.95 + head * exp(-ay * 4.0) * 1.4; c = mix(uCol * uCol * vec3(0.95, 0.75, 0.6), uCol, smoothstep(0.1, 0.6, f)); c = mix(c, vec3(1.0, 0.8, 0.36), clamp(hot, 0.0, 1.0)); c = mix(c, vec3(1.0, 0.96, 0.82), clamp(hot * 2.0 - 1.25 + head, 0.0, 1.0));
  } else if (uStyle == 4) {
    vec2 q = uHeld > 0.5 ? vec2(vS * 2.6 - uTime * 1.5, y * 1.1 + uSeed) : vec2(vD * 0.75 + uTime * 0.9, y * 1.5 + uSeed);
    float n = fbm(q * 1.8 + fbm(q * 2.3) * 1.1), wisp = pow(1.0 - abs(n * 2.0 - 1.0), 5.0);
    float edge = uHeld > 0.5 ? smoothstep(0.0, 0.15, vS) * (1.0 - vS) : 1.0 - k; float body = exp(-ay * ay * 7.0);
    a = (wisp * 0.95 + body * 0.2) * edge * (1.0 - ay) * 1.25 + head * exp(-ay * 4.5) * 1.5 + (uHeld > 0.5 ? 0.0 : exp(-ay * 22.0) * exp(-t * 12.0)); c = mix(uCol * vec3(0.8, 0.72, 1.0), vec3(0.86, 1.0, 0.94), clamp(wisp * 0.4 + head, 0.0, 1.0));
  } else {
    float core = exp(-ay * 34.0) * exp(-t * 7.0), x = fract(vD / 3.2 + uSeed) - 0.5, r = length(vec2(x * 3.2, y * 0.55 - 0.0));
    float moon = uHeld > 0.5 ? 0.0 : smoothstep(0.08, 0.0, abs(r - 0.2 - t * 1.1)) * step(0.0, x) * (1.0 - k) * (1.0 - ay);
    float dust = smoothstep(0.88, 0.98, n2(vec2(vD * 12.0, y * 7.0 + uSeed * 3.0 + t * 2.0))) * (1.0 - ay) * (1.0 - k);
    a = core * 1.5 + exp(-ay * 7.0) * 0.4 * exp(-t * 6.0) + moon * 1.1 + dust + head * exp(-ay * 7.0) * 1.6; if (uHeld > 0.5) a = (exp(-ay * 20.0) + exp(-ay * 4.5) * 0.22) * (0.75 + 0.25 * sin(uTime * 3.0)); c = mix(uCol, vec3(1.0), clamp(core + head + 0.25, 0.0, 1.0));
  }
  a *= uGain * vNear * smoothstep(1.0, 0.82, ay); if (uHeld < 0.5) a *= smoothstep(uLen, uLen - 0.05, vD);
  if (a < 0.004) discard;
  a *= vPast; gl_FragColor = vec4(c * min(a, 1.6), min(a, 1.0) * 0.35);
}`;

const strip = (() => {
  const g = new THREE.BufferGeometry(), st = new Float32Array((SEG + 1) * 4), idx = [];
  for (let i = 0; i <= SEG; i++) { st.set([i / SEG, -1, i / SEG, 1], i * 4); if (i < SEG) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  g.setAttribute('aSt', new THREE.BufferAttribute(st, 2)); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3)); g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); g.userData.shared = true;
  return g;
})();
const clock = { value: 0 }; // shared by every ribbon
function ribbon(style, color, held) {
  const m = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, // light over the picture, with a little body so it also shows against the sky
    uniforms: { uCloud: CLOUDS, uThin: { value: 1 }, uMine: { value: 0 }, uSpd: { value: SPEED }, uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color(color) }, uTime: clock, uAge: { value: 0 }, uLife: { value: LIFE[style] }, uWidth: { value: WIDTH[style] }, uSeed: { value: Math.random() }, uAmp: { value: 0.3 }, uHeld: { value: held ? 1 : 0 }, uGain: { value: 1 }, uLen: { value: 1 }, uStyle: { value: style } },
  });
  m.uniforms.uCol.value.convertLinearToSRGB(); // the ribbon writes screen colours
  const me = new THREE.Mesh(strip, m); me.frustumCulled = false; me.renderOrder = 12; return me;
}

// ------------------------------------------------------------------ shots in flight
const live = [], free = [];
let host = null;
function fly(style, color, a, b, o = {}) {
  let r = free.pop();
  if (!r) { r = ribbon(style, color, false); host.add(r); } else r.visible = true;
  const u = r.material.uniforms; u.uStyle.value = style; u.uCol.value.set(color).convertLinearToSRGB(); u.uA.value.copy(a); u.uB.value.copy(b); u.uLen.value = Math.max(0.05, a.distanceTo(b));
  u.uSeed.value = Math.random(); u.uAge.value = 0; u.uLife.value = LIFE[style] * (o.life || 1); u.uWidth.value = WIDTH[style] * (o.width || 1); u.uAmp.value = o.amp ?? 0.24; u.uThin.value = o.thin ?? 1; u.uSpd.value = style === 5 ? ARROW_SPEED : SPEED; // an arrow can be followed with the eye
  u.uGain.value = o.gain || 1; u.uMine.value = o.mine ? 1 : 0;
  live.push({ r, age: -(o.delay || 0), end: u.uLen.value / u.uSpd.value + u.uLife.value, landed: !o.land, land: o.land, mine: !!o.mine, off: null });
  r.visible = !o.delay;
}
const _d = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _eq = new THREE.Quaternion(), rnd = Math.random;
// ---- Artemis's arrows: a birch shaft with a silver head and three grey feathers, one on the bow, one in the air, some left standing in the wall
let arrowGeo = null;
function arrowGeometry() { // its nock is the origin, it points along -Z
  if (arrowGeo) return arrowGeo; const P = [], N = [], C = [], tri = (a, b, c, col) => { const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize(); for (const v of [a, b, c]) { P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); C.push(...col); } }, v = (x, y, z) => new THREE.Vector3(x, y, z);
  const WOOD = [0.5, 0.34, 0.2], DARK = [0.05, 0.06, 0.1], SILVER = [0.78, 0.82, 0.9], QUILL = [0.42, 0.45, 0.52];
  const tube = (z0, r0, z1, r1, col, S = 10) => { for (let i = 0; i < S; i++) { const a = (i / S) * 6.2832, b = ((i + 1) / S) * 6.2832, p = (t, r, z) => [v(Math.cos(t) * r, Math.sin(t) * r, z), new THREE.Vector3(Math.cos(t), Math.sin(t), 0)]; const q = [p(a, r0, z0), p(b, r0, z0), p(b, r1, z1), p(a, r1, z1)]; for (const j of [0, 2, 1, 0, 3, 2]) { P.push(...q[j][0].toArray()); N.push(...q[j][1].toArray()); C.push(...col); } } };
  tube(0.006, 0.0026, -0.008, 0.0042, DARK); tube(-0.008, 0.0036, -0.575, 0.0033, WOOD); tube(-0.03, 0.0041, -0.036, 0.0041, DARK); tube(-0.15, 0.0041, -0.157, 0.0041, DARK); tube(-0.572, 0.0046, -0.596, 0.0044, SILVER);
  for (let i = 0; i < 4; i++) { const a = i * 1.5708, b = a + 1.5708, w = (t, z) => (t % 3.1416 < 0.1 || t % 3.1416 > 3.04 ? v(Math.cos(t) * 0.0145, 0, z) : v(0, Math.sin(t) * 0.0042, z)); tri(w(a, -0.622), v(0, 0, -0.672), w(b, -0.622), SILVER); tri(w(a, -0.622), w(b, -0.622), v(0, 0, -0.592), SILVER); } // a leaf-shaped blade
  for (let i = 0; i < 3; i++) { const t = 1.5708 + i * 2.0944, h = [0.004, 0.0105, 0.0122, 0.0112, 0.0082, 0.004], at = (k, r) => v(Math.cos(t + r * 5) * r, Math.sin(t + r * 5) * r, -0.04 - k * 0.0216); for (let k = 0; k < 5; k++) { const A = at(k, 0.0033), B = at(k + 1, 0.0033), D = at(k, h[k]), E = at(k + 1, h[k + 1]), col = k % 2 ? QUILL : QUILL.map((q) => q * 0.5); tri(A, B, E, col); tri(A, E, D, col); tri(A, E, B, col); tri(A, D, E, col); } }
  arrowGeo = new THREE.BufferGeometry(); for (const [k, a] of [['position', P], ['normal', N], ['color', C]]) arrowGeo.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); arrowGeo.userData.shared = true; return arrowGeo;
}
export const arrowMesh = () => new THREE.Mesh(arrowGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25, emissive: 0x5f79c4, emissiveIntensity: 0.08 }));
const flying = [], quiver = [], AHEAD = new THREE.Vector3(0, 0, -1);
/** Loose an arrow. stick: it hits stone or sand and stays there for a few seconds. */
export function looseArrow(from, to, color, stick) {
  if (!fx.parent) return; const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), len = a.distanceTo(b); if (len < 0.3) return; const o = quiver.pop() || (flying.length > 24 ? flying.shift().o : arrowMesh()), dir = b.clone().sub(a).normalize();
  o.material.emissive.set(color); o.material.emissiveIntensity = 0.8; o.quaternion.setFromUnitVectors(AHEAD, dir); o.scale.setScalar(1.25); fx.parent.add(o); o.visible = true; flying.push({ o, a, b, dir, q: o.quaternion.clone(), len, age: 0, stick }); tickArrow(flying[flying.length - 1], 0);
}
function tickArrow(s, dt) {
  s.age += dt; const T = s.len / ARROW_SPEED, d = Math.min(s.len, s.age * ARROW_SPEED);
  if (s.age < T) { s.o.position.copy(s.a).addScaledVector(s.dir, Math.max(0, d - 0.74)); s.o.quaternion.copy(s.q); s.o.rotateZ(s.age * 26); return true; }
  if (!s.stick) return false; const t = s.age - T;
  if (!s.down) { s.down = true; if (s.b.y < 0.25 && s.dir.y > -0.5) { s.dir.y = -0.5 - Math.random() * 0.25; s.dir.normalize(); s.q.setFromUnitVectors(AHEAD, s.dir); } } // in the sand it stands up, however flat it came in
  s.o.material.emissiveIntensity = 0.3 + 0.6 * Math.exp(-t * 3); s.o.position.copy(s.b).addScaledVector(s.dir, -0.7); s.o.quaternion.copy(s.q); s.o.rotateX(Math.sin(t * 85) * 0.05 * Math.exp(-t * 9)); s.o.scale.setScalar(1.25 * Math.min(1, (4.5 - t) * 3)); return t < 4.45; // it quivers, stands, and is gone
}
/** A ribbon on its own, without a landing (the powers of skillfx.js). o: width, gain, amp, life (all times the style's own), thin: 1 narrow near its start like a shot. */
export function streak(style, color, from, to, o = {}) {
  if (!fx.parent) return; if (host !== fx.parent) { host = fx.parent; free.length = 0; live.length = 0; }
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to); if (a.distanceTo(b) < 0.03) return; fly(style, color, a, b, { thin: 0, ...o });
}
/**
 * Draw one shot. from / to: [x, y, z]. o.big: an over-charged or binding shot (wider and brighter). o.mine: you threw it, so it stays out of your own aim.
 */
export function throwShot(scene, god, color, from, to, o = {}) {
  if (host !== scene) { host = scene; free.length = 0; live.length = 0; }
  const style = styleOf(god), a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), len = a.distanceTo(b); if (len < 0.05) return;
  if (style === 5) looseArrow(from, to, color, o.stick);
  const mine = !!o.mine, k = o.big ? (mine ? 1.25 : 1.7) : 1;
  fly(style, color, a, b, { mine, width: k * (mine ? MINE.width[style] : 1), life: (o.big ? 1.3 : 1) * (mine ? MINE.life[style] : 1), gain: o.big && !mine ? 1.25 : 1, amp: Math.min(0.3, len * 0.045) * k * (mine ? MINE.amp : 1), land: () => landing(style, color, b, _d.subVectors(a, b).normalize(), o.big, mine) });
  if (style === 0 && !fx.reduced && !mine) { // forks that leave the bolt and die in the air
    _d.subVectors(b, a).normalize(); _u.set(-_d.z, 0, _d.x).normalize(); _v.crossVectors(_d, _u);
    const n = Math.min(4, 1 + Math.floor(len / 7));
    for (let i = 0; i < n; i++) { const s = 0.2 + rnd() * 0.7, l = Math.min(2.6, len * 0.16) * (0.5 + rnd() * 0.7), t = rnd() * 6.283; _p.lerpVectors(a, b, s); _q.copy(_p).addScaledVector(_d, l).addScaledVector(_u, Math.cos(t) * l * 0.6).addScaledVector(_v, Math.sin(t) * l * 0.6); fly(0, color, _p, _q, { width: 0.7, gain: 0.8, amp: 0.16, delay: (s * len) / SPEED, life: 0.8 }); }
  }
}
const bit = (mode, x, y, z, vx, vy, vz, life, s0, s1, col, a) => { const i = spawn(mode === M.SMOKE, mode, x, y, z, vx, vy, vz, life, s0, s1, col, a); return i; };
/** Where a shot lands: `n` points back to the thrower. */
function landing(style, color, p, n, big, mine) {
  const col = new THREE.Color(color).getHex(), x = p.x + n.x * 0.06, y = p.y + n.y * 0.06, z = p.z + n.z * 0.06, k = (big ? 1.5 : 1) * (mine ? 0.45 : 1), many = Math.round((fx.reduced ? 4 : mine ? 9 : 12) * (fx.dens || 1) * (big ? 1.5 : 1)), light = mine ? 0.45 : 1;
  let i = bit(M.GLOW, x, y, z, 0, 0, 0, mine ? 0.1 : 0.16, 0.95 * k, 0.3 * k, col, 0.9 * light); if (i >= 0) fx.add.prm[i] = 1.8;
  i = bit(M.GLOW, x, y, z, 0, 0, 0, 0.09, 0.4 * k, 0.1 * k, 0xffffff, 0.95 * light); if (i >= 0) fx.add.prm[i] = 1.4;
  const G = [3, 9, 1.5, -1.2, -0.7, 0.8][style], SP = [4.5, 3.4, 3, 2.2, 1.4, 2.6][style], LF = [0.3, 0.55, 0.45, 0.7, 0.9, 0.7][style], SZ = [0.09, 0.1, 0.08, 0.13, 0.17, 0.07][style];
  for (let j = 0; j < many; j++) {
    const vx = n.x * SP * rnd() + (rnd() - 0.5) * SP * 1.3, vy = n.y * SP * rnd() + (rnd() - 0.35) * SP, vz = n.z * SP * rnd() + (rnd() - 0.5) * SP * 1.3;
    const q = bit(style === 0 ? M.SHARD : M.GLOW, x, y, z, vx, vy, vz, LF * (0.5 + rnd() * 0.7), SZ * (0.7 + rnd()) * k, SZ * 0.2, rnd() < 0.35 ? 0xffffff : col, 0.95);
    if (q >= 0) { fx.add.grav[q] = G; if (style === 0) { fx.add.asp[q] = 3; fx.add.rot[q] = rnd() * 6.28; } }
  }
  if (!mine && (style === 1 || style === 3 || style === 4)) for (let j = 0; j < 3; j++) { const q = bit(M.SMOKE, x, y, z, n.x + (rnd() - 0.5), 0.5 + rnd() * 0.5, n.z + (rnd() - 0.5), 0.7, 0.25, 0.8 * k, [0, 0xa8d8dc, 0, 0x2a221e, 0x3a2f55][style], 0.3); if (q >= 0) fx.smoke.fi[q] = 0.12; }
  if (style === 2 || style === 5) { const q = bit(M.RING, x, y, z, 0, 0, 0, 0.3, 0.2, 1.3 * k, col, 0.7); if (q >= 0) fx.add.prm[q] = 0.06; }
}
/** Once a frame, in a match and in the menu. `eye`: the camera; your own trails stay on your hand while you move, or you would run into them. */
export function tickShots(now, dt, eye) {
  clock.value = (now / 1000) % 1000;
  for (let i = flying.length - 1; i >= 0; i--) if (!tickArrow(flying[i], dt)) { const o = flying[i].o; o.parent?.remove(o); quiver.push(o); flying.splice(i, 1); }
  for (let i = live.length - 1; i >= 0; i--) {
    const s = live[i]; s.age += dt; if (s.age < 0) continue;
    s.r.visible = true; const u = s.r.material.uniforms;
    if (s.mine && eye) { if (!s.off) s.off = u.uA.value.clone().sub(eye.position).applyQuaternion(_eq.copy(eye.quaternion).invert()); else { u.uA.value.copy(s.off).applyQuaternion(eye.quaternion).add(eye.position); u.uLen.value = Math.max(0.05, u.uA.value.distanceTo(u.uB.value)); } }
    u.uAge.value = Math.max(s.age, 0.012);
    if (!s.landed && s.age >= u.uLen.value / u.uSpd.value) { s.landed = true; s.land(); }
    if (s.age > s.end) { s.r.visible = false; free.push(s.r); live.splice(i, 1); }
  }
}
export function clearShots() { for (const s of flying) { s.o.parent?.remove(s.o); quiver.push(s.o); } flying.length = 0; for (const s of live) { s.r.visible = false; free.push(s.r); } live.length = 0; }

// ------------------------------------------------------------------ the power on a weapon in the hand
/** Ribbons that play along the business end of a god's weapon: from the shaft at `low` to the tip at `tip` (heights along the weapon's own +Y). */
export function weaponPower(god, color, low, tip) {
  const g = new THREE.Group(), style = styleOf(god), add = (a, b, w, o = {}) => { const r = ribbon(style, color, true), u = r.material.uniforms; u.uA.value.set(...a); u.uB.value.set(...b); u.uLen.value = r.material.uniforms.uA.value.distanceTo(u.uB.value); u.uWidth.value = w; u.uAmp.value = o.amp ?? 0.02; u.uGain.value = r.userData.gain = o.gain ?? 1; g.add(r); return r; };
  const h = tip - low;
  if (style === 0) { // Zeus's open hand (origin = where a shaft would run, fingers -z, palm -x, thumb +y). TIP: his fingertips in the claw he makes (knight.js CLAW), thumb first
    const TIP = [[-0.012, 0.071, -0.03], [0.018, 0.03, -0.086], [0.013, 0.005, -0.104], [0.01, -0.013, -0.088], [0.013, -0.032, -0.052]], Q = [-0.055, 0.012, -0.05];
    TIP.forEach((p, k) => { add(Q, p, 0.024, { amp: 0.014 }); const n = TIP[k + 1]; if (n) add(p, n, 0.02, { amp: k ? 0.012 : 0.022, gain: 0.9 }); }); // from fingertip to fingertip and into the ball of it before the palm
    add(TIP[0], TIP[2], 0.024, { amp: 0.024 }); add(TIP[1], [-0.01, 0.03, -0.17], 0.024, { amp: 0.016 }); add(TIP[3], [-0.02, -0.02, -0.165], 0.022, { amp: 0.016 }); // and off the ends of them
    add([0.066, 0.02, 0.075], [0.052, 0.032, -0.03], 0.018, { amp: 0.009, gain: 0.8 }); add([0.068, -0.012, 0.07], [0.054, -0.012, -0.03], 0.016, { amp: 0.009, gain: 0.7 }); // over the back of the hand
  }
  if (style === 1) { add([0, low + h * 0.2, 0], [0, tip + 0.02, 0], 0.075, { gain: 1.5 }); add([0, low + h * 0.45, 0], [0, tip + 0.06, 0], 0.045, { gain: 1.3 }); }
  if (style === 2) { add([0, low + h * 0.4, 0], [0, tip + 0.05, 0], 0.085, { gain: 1.1 }); add([0, tip - 0.1, 0], [0, tip + 0.09, 0], 0.05, { gain: 1.2 }); }
  if (style === 3) { add([0, tip - h * 0.75, 0], [0, tip + h * 0.5, 0], 0.13, { gain: 1.2 }); add([0, tip - h * 0.6, 0.015], [0.03, tip + h * 0.3, 0.015], 0.085); add([0, tip - h * 0.45, -0.015], [-0.03, tip + h * 0.38, -0.015], 0.08); }
  if (style === 4) { add([0, tip - h * 0.7, 0], [0, tip + h * 0.8, 0], 0.12, { gain: 1.5 }); add([0, tip - h * 0.5, 0.01], [-0.03, tip + h * 0.6, 0.01], 0.085, { gain: 1.2 }); }
  if (style === 5) { add([0, 0.045, 0.1], [0, 0.045, -0.56], 0.05, { gain: 0.6 }); add([0, 0.045, -0.42], [0, 0.045, -0.6], 0.07, { gain: 0.8 }); } // moonlight along the arrow that lies on the string (weapon.js setBow)
  return g;
}
