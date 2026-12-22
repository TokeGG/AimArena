// The big pieces of the powers, all drawn or modelled for this game: signs that burn on the sand, domes, the scaled bubble of the shield, vines that grow round a bound player, ice that
// bursts out of the ground, the whirl of the gravity well, the bronze chain of the grapple and the ram a player turns into (art/power_props.py). skillfx.js decides when each one plays.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fx, CLOUDS, CLOUD_GLSL } from './firefx.js';
import { fetchModel } from './modelpack.js';

const TAU = Math.PI * 2, rnd = Math.random, clock = { value: 0 };
const screenCol = (hex) => new THREE.Color(hex).convertLinearToSRGB(); // these shaders write screen colours
const keep = (x) => { x.userData = { ...x.userData, shared: true }; return x; };

// ------------------------------------------------------------------ signs on the ground
export const SIGN = { SHOCK: 0, FROST: 1, TRAP: 2, WHIRL: 3, LAVA: 4, WREATH: 5, KEY: 6, THORN: 7, SUN: 8 };
const NOISE = `
float h1(float n){ return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return n2(p) * .52 + n2(p * 2.07 + 3.1) * .28 + n2(p * 4.3 + 7.7) * .2; }
// one tile of a running Greek key, 8 wide and 7 high; uv in 0..1
float key1(vec2 uv){ if (uv.y < 0. || uv.y >= 1.) return 0.; int c = int(floor(fract(uv.x) * 8.)), r = 6 - int(floor(uv.y * 7.)); int row = r == 0 ? 254 : r == 1 ? 130 : r == 2 ? 186 : r == 3 ? 162 : r == 4 ? 190 : r == 5 ? 128 : 255; return float((row >> (7 - c)) & 1); }
float key(vec2 uv, vec2 w){ return .25 * (key1(uv + w * vec2(.25, .1)) + key1(uv + w * vec2(-.25, .25)) + key1(uv + w * vec2(.1, -.25)) + key1(uv + w * vec2(-.1, -.1))); }
`;
const SIGN_V = `${CLOUD_GLSL} varying vec2 vP; varying float vPast; void main(){ vP = position.xy * 2.; vec4 w = modelMatrix * vec4(position, 1.); vPast = pastClouds(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
const SIGN_F = `precision highp float; varying vec2 vP; varying float vPast; uniform float uTime, uAge, uLife, uGain, uSeed, uR; uniform vec3 uCol; uniform int uStyle;
#define TAU 6.2831853
${NOISE}
float crackle(vec2 p){ vec2 ip = floor(p), fp = fract(p); float d1 = 9., d2 = 9.; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(float(i), float(j)), q = o + .5 + .45 * sin(6.2831 * vec2(h2(ip + o), h2(ip + o + 31.))) - fp; float d = dot(q, q); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; } return sqrt(d2) - sqrt(d1); }
float line(float d, float w){ float e = fwidth(d) + 1e-4; return 1. - smoothstep(w - e, w + e, abs(d)); }
float meander(float r, float a, float r0, float w, float n){ vec2 uv = vec2(a / TAU * n, (r - r0) / w); vec2 f = vec2(fwidth(r) / (TAU * max(r, .05)) * n * 1.2, fwidth(r) / w); return key(uv, min(f, vec2(.5))); }
void main(){
  float r = length(vP); if (r > 1.) discard; float a = atan(vP.y, vP.x), k = clamp(uAge / uLife, 0., 1.), out1 = 1. - k; vec3 c = vec3(0.); float al = 0.;
  if (uStyle == 0) { // a blow against the ground: the front runs outwards, sand streaks behind it, cracks stay for a moment
    float f = .08 + .9 * (1. - pow(1. - k, 3.2)), d = r - f, w = .035 + .05 * k;
    float front = exp(-d * d / (w * w)) * pow(out1, 1.2) * (.25 + 1.1 * smoothstep(.25, .8, fbm(vec2(a * 6. + uSeed, r * 5. - uAge * 3.)))), streak = n2(vec2(a * 17., r * 3.5 - uAge * 9. + uSeed)) * n2(vec2(a * 41., uSeed));
    float behind = step(d, 0.) * smoothstep(-.55, 0., d) * streak * 2.6 * pow(out1, 1.6);
    float ca = a * 1.9 + uSeed + fbm(vec2(r * 4.5, uSeed * 3.)) * 1.7, cr = abs(fract(ca) - .5) * r, crack = (1. - smoothstep(.004, .02, cr)) * step(r, f * .92) * smoothstep(.95, .3, r) * smoothstep(1., .5, k);
    c = uCol * (front * 1.05 + behind) + vec3(1.) * front * front * .25 + uCol * crack * .5 * out1; al = clamp(front * .35 + behind * .25 + crack * .75, 0., .9);
  } else if (uStyle == 1) { // frost: six ferns of ice shoot out over the sand between frozen plates
    float f = 1.02 * (1. - pow(1. - min(1., uAge * 5.), 2.5)), keepOn = 1. - smoothstep(.55, 1., k), sec = floor((a + uSeed) / TAU * 9.); float s = mod(a + uSeed + (fbm(vP * 4. + uSeed) - .5) * .22, TAU / 9.) - TAU / 18.; vec2 p = r * vec2(cos(s), abs(sin(s))) / (.72 + .3 * h1(mod(sec, 9.) + floor(uSeed * 7.)));
    float spine = exp(-p.y * 70. / (1.2 - r)), q = p.x - p.y * .62, br = abs(fract(q * 9.) - .5) * 2., reach = .3 * (1.05 - p.x) * (.5 + .6 * h1(floor(q * 9.) + sec)) * step(p.x, 1.), twig = smoothstep(.72, 1., br) * smoothstep(reach, reach * .5, p.y) * smoothstep(.02, .08, q);
    float q2 = p.x * .55 + p.y * 1.05, tw2 = smoothstep(.8, 1., abs(fract(q2 * 23.) - .5) * 2.) * twig * .6 + smoothstep(.86, 1., abs(fract(q2 * 17.) - .5) * 2.) * smoothstep(reach * 1.2, reach * .3, p.y) * .35;
    float plate = fbm(vP * uR * 2.2 + uSeed) , cells = 1. - smoothstep(.0, .09, crackle(vP * uR * 1.5 + uSeed)), ice = max(max(spine * step(p.x, 1.), twig), max(tw2, cells * .3)), edge = exp(-pow((r - f) * 26., 2.)) * smoothstep(.5, .0, k * 2.), in1 = smoothstep(f, f - .07, r) * smoothstep(1., .86, r + (plate - .5) * .3);
    c = (mix(uCol, vec3(1.), .55) * ice * 1.05 + uCol * (.1 + .24 * plate) + vec3(1.) * smoothstep(.6, .78, plate) * .1) * in1 * keepOn + uCol * edge * .7; al = in1 * keepOn * (.24 + .4 * ice);
  } else if (uStyle == 2) { // the trap that waits: a key ring that turns slowly round a star of ice
    float b = .75 + .25 * sin(uTime * 2.2), n = floor(uR * 9. + .5), ring = meander(r, a + uTime * .12, .78, .16, n) + line(r - .97, .012) + line(r - .755, .008);
    float s = mod(a - uTime * .2, TAU / 6.) - TAU / 12.; vec2 p = r * vec2(cos(s), abs(sin(s))); float star = line(p.y, .012) * step(r, .62) + smoothstep(.75, 1., abs(fract((p.x - p.y * .6) * 7.) - .5) * 2.) * smoothstep(.14, .05, p.y) * step(p.x, .56) * step(.12, p.x);
    c = uCol * (ring * .95 + star * .8 * b + .16 * smoothstep(1., .2, r)) + vec3(.9, .97, 1.) * star * .25 * b; al = clamp(ring * .4 + .12 * smoothstep(1., .9, r), 0., .6);
  } else if (uStyle == 3) { // Charybdis: everything turns inwards into the dark
    float g = a + log(r + .04) * 2.6 + uTime * 2.6, m = fbm(vec2(g * 1.6 / 1.0, r * 7. + uTime * 2.2)), arm = pow(.5 + .5 * sin(g * 3.), 2.5) * (.35 + 1.1 * m), foam = smoothstep(.62, .8, m) * pow(.5 + .5 * sin(g * 3. + .5), 4.);
    float n = floor(uR * 7. + .5), rim = meander(r, a - uTime * .35, .885, .1, n) + line(r - .995, .012) * .6, body = smoothstep(.9, .55, r);
    c = uCol * (arm * body * 1.25 + rim * .85) + mix(uCol, vec3(1.), .7) * foam * body * .9 + uCol * exp(-r * 9.) * 1.8; al = clamp(body * (.42 + .4 * smoothstep(.6, .05, r)) + rim * .35, 0., .88);
  } else if (uStyle == 4) { // the ground itself on fire: black crust, glowing cracks
    vec2 p = vP * uR * 1.25 + uSeed; p += .22 * vec2(n2(p * 2.3 + uTime * .15), n2(p * 2.3 + 9.)); vec2 ip = floor(p), fp = fract(p); float d1 = 9., d2 = 9.;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(float(i), float(j)), q = o + .5 + .42 * sin(6.2831 * vec2(h2(ip + o), h2(ip + o + 31.)) + uTime * .25) - fp; float d = dot(q, q); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
    float e = sqrt(d2) - sqrt(d1), rag = r + (fbm(vec2(cos(a), sin(a)) * 2.4 + uSeed) - .5) * .34, mask = smoothstep(.97, .84, rag) * smoothstep(0., .25, uAge) , heat = .75 + .5 * n2(p * 1.3 - uTime * .5), hot = (1. - smoothstep(.0, .17 * heat, e)), warm = exp(-e * 5.5) * heat, rimHot = smoothstep(.12, .0, abs(rag - .87)) * .8;
    float glow1 = clamp(hot + rimHot, 0., 1.2); c = (mix(vec3(.75, .09, .01), vec3(1., .5, .09), hot) * (glow1 * 1.15 + warm * .55) + vec3(1., .85, .5) * pow(hot, 4.) * .55) * mask * (.85 + .15 * sin(uTime * 5. + uSeed)); al = mask * mix(.86, .25, hot);
  } else if (uStyle == 5) { // a laurel wreath grows from the back to the brow
    float s = abs(a + TAU * .25); s = (s > 3.14159 ? TAU - s : s) / 3.14159; float grow = 1. - pow(1. - min(1., uAge * 2.4), 2.), n = 15., cell = floor(s * n), ft = fract(s * n) - .5, on = smoothstep(cell / n, cell / n + .12, grow * 1.1), fade = 1. - smoothstep(.6, 1., k); float body = 0., rib = 0., tone = 0.;
    for (int j = -1; j <= 1; j += 2) { float sg = float(j), x = (ft + .02) * 3.14159 * .8 / n, y = (r - .8 - sg * .066); float ca = .78, sa = .62 * sg; vec2 q = vec2(x * ca + y * sa, -x * sa + y * ca) / vec2(.125, .046); float w = 1. - q.x * q.x, inl = smoothstep(0., .22, w * .92 - abs(q.y)) * step(abs(q.x), 1.); body = max(body, inl); rib = max(rib, inl * smoothstep(.13, .02, abs(q.y))); tone = max(tone, inl * (.55 + .45 * q.y * sg)); }
    float stem = line(r - .8, .009) * step(s, grow) * step(s, .97), leaf = body * on * step(s, .985); c = (mix(vec3(.05, .16, .04), mix(uCol, vec3(.5, .62, .2), .55), tone) * leaf * .95 + vec3(1., .86, .42) * (rib * leaf * .75 + stem * .8)) * fade + uCol * (.2 * exp(-pow((r - .8) * 7., 2.)) + .1 * smoothstep(1., 0., r)) * fade * smoothstep(0., .1, uAge); al = max(leaf * .85, stem * .8) * fade;
  } else if (uStyle == 6) { // a ring of Greek key opens and is gone
    float o = 1. - pow(1. - k, 3.), r0 = .3 + .5 * o, n = floor(8. + uR * 7.), ring = meander(r, a + uSeed + k * .4, r0, .15, n) + line(r - r0 + .02, .009) + line(r - r0 - .175, .012), rays = pow(n2(vec2(a * 23., uSeed)), 3.) * smoothstep(r0, 0., r) * 1.4;
    c = (uCol * (ring + rays * .7) + vec3(1.) * ring * .35 * out1) * pow(out1, .8); al = ring * .45 * out1;
  } else if (uStyle == 7) { // a crown of thorns
    float o = 1. - pow(1. - min(1., k * 2.2), 3.), r0 = .35 + .42 * o, w1 = r - r0 - .05 * sin(a * 9. + uSeed), w2 = r - r0 + .05 * sin(a * 9. + uSeed + .4), st = max(line(w1, .02), line(w2, .017)), t = a * 9. / TAU * 2., cell = floor(t), ft = fract(t) - .5, side = mod(cell, 2.) * 2. - 1., th = (r - r0 - .05 * sin((cell + .5) * TAU / 18. * 9. + uSeed)) * side; float spike = step(0., th) * (1. - smoothstep(.0, .012, abs(ft) * .16 - .022 * (1. - th / .15))) * step(th, .15);
    float m = max(st, spike), f2 = 1. - smoothstep(.55, 1., k); c = (uCol * m * 1.05 + vec3(1.) * m * .18) * f2 + uCol * exp(-pow((r - r0) * 6., 2.)) * .35 * f2; al = m * .75 * f2;
  } else { // the sun of Vergina: sixteen rays, long and short
    float o = 1. - pow(1. - min(1., k * 2.5), 3.), i = floor((a + uSeed) / TAU * 16.), s = (fract((a + uSeed) / TAU * 16.) - .5) * TAU / 16., lng = mix(.62, .97, mod(i, 2.)) * o, w = .058 * (1. - smoothstep(.26, lng + .001, r)), ray = smoothstep(.006, -.006, abs(s) * r - w) * step(.27, r) * step(r, lng), disc = line(r - .22 * o, .012) + smoothstep(.17, .15, r / max(o, .01)) * .85, f2 = pow(out1, .7);
    c = (mix(uCol, vec3(1.), .25) * (ray + disc) + uCol * .4 * exp(-r * 3.)) * f2; al = (ray + disc) * .5 * f2;
  }
  float g = uGain * vPast; gl_FragColor = vec4(c * g, al * min(1., g));
}`;
const signGeo = keep(new THREE.PlaneGeometry(1, 1));
/** A sign that stays until you take it away (zones): lay it down, then call userData.tick(age, gain). */
export function layedSign(style, R, col, life = 1) {
  const m = new THREE.ShaderMaterial({ vertexShader: SIGN_V, fragmentShader: SIGN_F, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uCloud: CLOUDS, uTime: clock, uAge: { value: 0 }, uLife: { value: life }, uGain: { value: 1 }, uSeed: { value: rnd() * 6 }, uR: { value: R }, uCol: { value: screenCol(col) }, uStyle: { value: style } } });
  const me = new THREE.Mesh(signGeo, m); me.rotation.x = -Math.PI / 2; me.scale.set(R * 2, R * 2, 1); me.position.y = 0.045; me.renderOrder = 3; me.frustumCulled = false;
  me.userData.tick = (age, gain) => { m.uniforms.uAge.value = age; m.uniforms.uGain.value = gain; }; return me;
}
// ------------------------------------------------------------------ things that play once and go back to their pool
const live = [], pools = new Map();
let host = null;
function play(kind, make, life, set, tick) {
  if (!fx.parent) return null; if (host !== fx.parent) { host = fx.parent; live.length = 0; pools.clear(); }
  let free = pools.get(kind); if (!free) pools.set(kind, free = []);
  const o = free.pop() || make(); set(o); o.visible = true; host.add(o); const e = { kind, o, age: 0, life, tick }; tick(o, 0, 0); live.push(e); return e;
}
/** Once a frame. */
export function tickPowers(now, dt) {
  clock.value = (now / 1000) % 1000;
  for (let i = live.length - 1; i >= 0; i--) { const e = live[i]; e.age += dt; if (e.age >= e.life) { host.remove(e.o); e.o.visible = false; pools.get(e.kind)?.push(e.o); live.splice(i, 1); } else e.tick(e.o, e.age, e.age / e.life); }
}
export function clearPowers() { for (const e of live) { e.o.parent?.remove(e.o); pools.get(e.kind)?.push(e.o); } live.length = 0; }
/** A sign that burns on the ground for a moment. */
export function sign(style, x, y, z, R, life, col, gain = 1) {
  play('sign', () => layedSign(0, 1, 0xffffff), life, (o) => { const u = o.material.uniforms; u.uStyle.value = style; u.uLife.value = life; u.uR.value = R; u.uSeed.value = rnd() * 6; u.uCol.value.copy(screenCol(col)); o.scale.set(R * 2, R * 2, 1); o.position.set(x, y + 0.045 + rnd() * 0.006, z); o.rotation.z = rnd() * TAU * (style === SIGN.WREATH ? 0 : 1); }, (o, age) => o.userData.tick(age, gain));
}
// ---- a dome of force that swells and tears apart
const domeGeo = keep(new THREE.SphereGeometry(1, 56, 28, 0, TAU, 0, Math.PI * 0.55));
export function dome(x, y, z, R, life, col, gain = 1) {
  play('dome', () => new THREE.Mesh(domeGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uCloud: CLOUDS, uK: { value: 0 }, uTime: clock, uCol: { value: new THREE.Color() }, uGain: { value: 1 } },
    vertexShader: `${CLOUD_GLSL} varying vec3 vN, vV, vO; varying float vPast; void main(){ vO = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vV = normalize(cameraPosition - w.xyz); vPast = pastClouds(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `precision highp float; varying vec3 vN, vV, vO; varying float vPast; uniform float uK, uTime, uGain; uniform vec3 uCol; ${NOISE} void main(){ float a = atan(vO.z, vO.x), f = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.4), s = fbm(vec2(a * 4. + vO.y * 2.5, vO.y * 3. - uK * 4.)), st = smoothstep(.5, .85, fbm(vec2(a * 2.4 + vO.y * 5. + uK * 2., vO.y * 14.))), tear = smoothstep(uK * 1.15 - .3, uK * 1.15, s), o = (f * (.3 + .5 * s) + st * (.12 + .6 * f) + smoothstep(.2, 0., vO.y) * .22 * s) * tear * (1. - uK * uK); gl_FragColor = vec4(uCol * o * uGain * vPast, 1.); }` })),
  life, (o) => { o.position.set(x, y, z); o.material.uniforms.uCol.value.copy(screenCol(col)); o.material.uniforms.uGain.value = gain; o.renderOrder = 18; o.frustumCulled = false; }, (o, age, k) => { o.material.uniforms.uK.value = k; o.scale.setScalar(R * (0.12 + 0.88 * (1 - Math.pow(1 - k, 3)))); });
}
// ---- ice that shoots out of the ground: every spike is a six-sided crystal, taller towards the middle, leaning away from it
const N_ICE = 46;
const iceGeo = (() => {
  const p = [], c = [], ring = (r, y) => Array.from({ length: 6 }, (_, i) => [Math.cos(i * TAU / 6) * r, y, Math.sin(i * TAU / 6) * r]), A = ring(0.5, -0.1), B = ring(0.43, 0.66), T = [0.07, 1, 0.04]; const tri = (a, b, d, i) => { p.push(...a, ...b, ...d); c.push(i, i, i); };
  for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; tri(A[i], B[i], B[j], i); tri(A[i], B[j], A[j], i); tri(B[i], T, B[j], i + 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('face', new THREE.Float32BufferAttribute(c, 1)); g.computeVertexNormals(); return keep(g);
})();
const ICE_V = `${CLOUD_GLSL} attribute float face; attribute vec2 born; uniform float uAge, uLife; varying vec3 vN, vV, vO; varying float vF, vPast; void main(){ float t = uAge - born.x, up = t < 0. ? 0. : 1. - pow(1. - min(1., t * 9.), 3.) + .12 * sin(min(1., t * 5.) * 3.1416), gone = smoothstep(uLife - .32 - born.y * .15, uLife - .05, uAge); vec3 p = position; p.y = p.y * up - gone * 1.25; p.xz *= min(1., up * 1.5);
  mat4 M = modelMatrix * instanceMatrix; vec4 w = M * vec4(p, 1.); vO = position; vF = face + born.y * 7.; vN = normalize(mat3(M) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)))); vV = normalize(cameraPosition - w.xyz); vPast = pastClouds(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
const ICE_F = `precision highp float; varying vec3 vN, vV, vO; varying float vF, vPast; uniform vec3 uCol; ${NOISE} void main(){ vec3 n = normalize(vN), v = normalize(vV); float f = pow(1. - abs(dot(n, v)), 2.2), sp = pow(max(0., dot(reflect(-v, n), normalize(vec3(-.45, .8, .35)))), 24.), lit = .35 + .65 * max(0., dot(n, normalize(vec3(-.45, .8, .35)))), vein = smoothstep(.56, .62, n2(vec2(vO.y * 5. + vF * 3.7, (vO.x + vO.z) * 9.))) * .5;
  vec3 c = mix(uCol * vec3(.16, .3, .48), uCol, lit * .75) * (.55 + .5 * vO.y) + vec3(.85, .95, 1.) * (f * .55 + sp * 1.1 + vein * .3) + uCol * .12 * h1(floor(vF)); gl_FragColor = vec4(c, .93 * vPast); }`;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
/** Spikes between radius r0 and R round a point. n: how many (at most 46), high: metres. */
export function ice(x, y, z, r0, R, n, high, life, col) {
  play('ice', () => { const me = new THREE.InstancedMesh(iceGeo.clone(), new THREE.ShaderMaterial({ vertexShader: ICE_V, fragmentShader: ICE_F, transparent: true, side: THREE.DoubleSide, uniforms: { uCloud: CLOUDS, uAge: { value: 0 }, uLife: { value: 1 }, uCol: { value: new THREE.Color() } } }), N_ICE); me.geometry.setAttribute('born', new THREE.InstancedBufferAttribute(new Float32Array(N_ICE * 2), 2)); me.frustumCulled = false; return me; }, life, (o) => {
    const b = o.geometry.getAttribute('born'); o.count = Math.min(N_ICE, n); o.position.set(x, y, z); o.material.uniforms.uLife.value = life; o.material.uniforms.uCol.value.copy(screenCol(col));
    for (let i = 0; i < o.count; i++) { const u = (i + 0.5) / o.count, a = i * 2.39996 + rnd() * 0.5, r = r0 + (R - r0) * Math.sqrt(u), h = high * (0.45 + 0.55 * (1 - u) + 0.25 * rnd()), w = h * (0.17 + 0.09 * rnd()); _p.set(Math.cos(a) * r, 0, Math.sin(a) * r); _e.set(0, -a, -(0.22 + 0.5 * u + 0.2 * rnd()), 'YXZ'); _q.setFromEuler(_e); _s.set(w, h, w); o.setMatrixAt(i, _m.compose(_p, _q, _s)); b.setXY(i, r * 0.022, rnd()); }
    o.instanceMatrix.needsUpdate = true; b.needsUpdate = true;
  }, (o, age) => { o.material.uniforms.uAge.value = age; });
}
// ------------------------------------------------------------------ vines round a bound player
let vineGeo = null;
function vineGeometry() {
  if (vineGeo) return vineGeo; const P = [], N = [], C = [], T = [], B = [], I = []; const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), n = new THREE.Vector3(); let seed = 5; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const at = (v, t, out) => { const g = v.a + v.s * t * v.turns * TAU, r = 0.62 * (1 - t) ** 3 + v.r + 0.035 * Math.sin(t * 17 + v.a * 3); return out.set(Math.cos(g) * r, 0.02 + t * v.h + 0.02 * Math.sin(t * 23 + v.a), Math.sin(g) * r); };
  const vines = [0, 1, 2, 3, 4].map((i) => ({ a: i * TAU / 5 + 0.3, s: i % 2 ? 1 : -1, turns: 1.05 + 0.35 * R(), h: 1.05 + 0.5 * R(), r: 0.33 + 0.05 * R(), w: 0.02 + 0.009 * R() }));
  for (const v of vines) {
    const SEG = 72, RAD = 7, base = P.length / 3;
    for (let i = 0; i <= SEG; i++) { const t = i / SEG; at(v, t, a); at(v, Math.min(1, t + 0.004), b); at(v, Math.max(0, t - 0.004), d); b.sub(d).normalize(); u.set(0, 1, 0).cross(b).normalize(); w.crossVectors(b, u); const rad = v.w * (1 - 0.82 * t) * (1 + 0.16 * Math.sin(i * 1.7)); for (let k = 0; k <= RAD; k++) { const g = (k / RAD) * TAU; n.copy(u).multiplyScalar(Math.cos(g)).addScaledVector(w, Math.sin(g)); P.push(a.x + n.x * rad, a.y + n.y * rad, a.z + n.z * rad); N.push(n.x, n.y, n.z); const q = 0.75 + 0.35 * Math.sin(i * 1.7 + k); C.push(0.1 * q, 0.16 * q, 0.045 * q); T.push(t); B.push(a.x, a.y, a.z); } }
    for (let i = 0; i < SEG; i++) for (let k = 0; k < RAD; k++) { const q = base + i * (RAD + 1) + k; I.push(q, q + 1, q + RAD + 1, q + 1, q + RAD + 2, q + RAD + 1); }
    for (let l = 0; l < 15; l++) { // leaves: a folded blade on a short stalk, turned outwards
      const t = 0.08 + 0.9 * (l + R() * 0.6) / 15, L = 0.085 + 0.06 * R(), W = L * 0.36; at(v, t, a); const out = b.set(a.x, 0, a.z).normalize(), side = d.set(-out.z, 0, out.x).multiplyScalar(R() < 0.5 ? 1 : -1); const dir = u.copy(out).multiplyScalar(0.55 + 0.4 * R()).addScaledVector(side, 0.5 + 0.5 * R()).setY(0.25 + 0.7 * R()).normalize().clone(), across = w.crossVectors(dir, out).normalize().clone(), up = n.crossVectors(across, dir).normalize().clone(); const b0 = P.length / 3, S = 6, tint = 0.8 + 0.5 * R();
      for (let i = 0; i <= S; i++) { const s = i / S, wd = W * Math.sin(Math.PI * Math.pow(s, 0.75)) * (1 - 0.25 * s), droop = -0.35 * L * s * s; for (const k of [-1, 0, 1]) { P.push(a.x + dir.x * L * s + across.x * wd * k + up.x * (Math.abs(k) * wd * 0.45 + droop), a.y + dir.y * L * s + across.y * wd * k + up.y * (Math.abs(k) * wd * 0.45 + droop), a.z + dir.z * L * s + across.z * wd * k + up.z * (Math.abs(k) * wd * 0.45 + droop)); N.push(up.x - across.x * k * 0.4, up.y - across.y * k * 0.4, up.z - across.z * k * 0.4); const g = k ? 1 : 1.7; C.push(0.09 * tint * g, 0.3 * tint * (k ? 1 : 1.25), 0.05 * tint * g); T.push(t); B.push(a.x, a.y, a.z); } }
      for (let i = 0; i < S; i++) for (const k of [0, 1]) { const q = b0 + i * 3 + k; I.push(q, q + 3, q + 1, q + 1, q + 3, q + 4); }
    }
  }
  const g = new THREE.BufferGeometry(); for (const [k, arr, s] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['aT', T, 1], ['aBase', B, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(arr, s)); g.setIndex(I); vineGeo = keep(g); return g;
}
/** Vines for one player. userData.tick(rooted, dt): they shoot up while the player is bound and wither away after. */
export function vines() {
  const grow = { value: 0 }, m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide, emissive: 0x0b2a08, emissiveIntensity: 0.8 });
  m.onBeforeCompile = (s) => { s.uniforms.uGrow = grow; s.vertexShader = 'attribute float aT; attribute vec3 aBase; uniform float uGrow;\n' + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = mix(aBase, position, smoothstep(aT - .02, aT + .14, uGrow * 1.16)); if (uGrow * 1.16 < aT - .02) transformed = vec3(0., -.2, 0.);'); }; m.customProgramCacheKey = () => 'vines';
  const me = new THREE.Mesh(vineGeometry(), m); me.castShadow = true; me.visible = false; me.frustumCulled = false;
  me.userData.tick = (on, dt) => { grow.value = Math.min(1, Math.max(0, grow.value + (on ? dt * 5 : -dt * 4))); me.visible = grow.value > 0.01; }; return me;
}
// ------------------------------------------------------------------ the shield: a bubble of overlapping scales, like the aegis, with a gold key band
export const aegisGeo = keep(new THREE.SphereGeometry(1.15, 64, 44));
export function aegisMaterial(col) {
  return new THREE.ShaderMaterial({ uniforms: { uCloud: CLOUDS, uTime: { value: 0 }, uHitT: { value: 9 }, uHitA: { value: 0 }, uCol: { value: screenCol(col) } }, transparent: true, depthWrite: false, side: THREE.FrontSide,
    vertexShader: `${CLOUD_GLSL} varying vec3 vN, vO, vV; varying float vPast; void main(){ vO = normal; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vV = normalize(cameraPosition - w.xyz); vPast = pastClouds(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `precision highp float; varying vec3 vN, vO, vV; varying float vPast; uniform float uTime, uHitT, uHitA; uniform vec3 uCol; ${NOISE}
      vec2 scale(vec2 p){ float row = floor(p.y), best = 0., ed = 0.; for (int j = 0; j <= 1; j++) { float r = row + float(j); vec2 q = vec2(fract(p.x + .5 * mod(r, 2.)) - .5, p.y - r); float d = length(q * vec2(1., .8) + vec2(0., .0)); if (q.y <= 1.01 && d < .78) { best = 1. - d; ed = smoothstep(.66, .76, d) ; break; } } return vec2(best, ed); }
      void main(){ vec3 n = normalize(vN); float f = pow(1. - abs(dot(n, normalize(vV))), 2.1), a = atan(vO.z, vO.x), lat = asin(clamp(vO.y, -1., 1.));
        vec2 s = scale(vec2(a * 4.7746 / 1. , lat * 6.4 + 30.)); float pole = smoothstep(1.35, .95, abs(lat)); vec3 hd = vec3(cos(uHitA), 0., sin(uHitA)); float rip = max(0., 1. - uHitT * 1.9) * smoothstep(.3, 0., abs(acos(clamp(dot(n, hd), -1., 1.)) - uHitT * 2.6)), near = max(0., 1. - uHitT * 1.6) * smoothstep(1.1, 0., acos(clamp(dot(n, hd), -1., 1.)));
        float sheen = pow(.5 + .5 * sin(lat * 3. - uTime * 2.2 + sin(a * 2.) * .6), 6.), band = key(vec2(a / 6.2831853 * 22., (lat + .1) / .2), vec2(fwidth(lat) * 6., fwidth(lat) * 5.)) + (1. - smoothstep(.006, .014, abs(abs(lat) - .125)));
        float show = f * .85 + .05 + sheen * .12 + near * .8, sc = s.y * pole * show; vec3 gold = vec3(1., .78, .34);
        vec3 c = uCol * (.35 + f * .75 + rip * 1.1) + vec3(1.) * (sc * .35 + rip * .5) + gold * band * (.35 + f * .9 + near); float al = .035 + f * .38 + sc * .34 + rip * .6 + band * (.16 + f * .5) + near * .12; gl_FragColor = vec4(c, min(.88, al) * vPast); }` });
}
// ------------------------------------------------------------------ the whirl of the gravity well, over its sign on the ground
export function whirl(R, col) {
  const prof = []; for (let i = 0; i <= 26; i++) { const t = i / 26; prof.push(new THREE.Vector2(R * (0.9 * Math.pow(1 - t, 2.6) + 0.085 + 0.1 * t * t), 0.04 + t * 2.5)); }
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uCloud: CLOUDS, uTime: clock, uGain: { value: 0 }, uCol: { value: screenCol(col) } },
    vertexShader: `${CLOUD_GLSL} varying vec2 vU; varying float vPast; void main(){ vU = uv; vec4 w = modelMatrix * vec4(position, 1.); vPast = pastClouds(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `precision highp float; varying vec2 vU; varying float vPast; uniform float uTime, uGain; uniform vec3 uCol; ${NOISE} float loop(vec2 p){ float x = fract(p.x); return mix(fbm(vec2(x * 7., p.y)), fbm(vec2(x * 7. - 7., p.y)), smoothstep(.75, 1., x)); } void main(){ float h = vU.y, g = vU.x + h * 1.15 - uTime * .55; float a = loop(vec2(g, h * 3.2 + uTime * .9)), b = loop(vec2(g * 2., h * 5. + uTime * 1.6)); float s = smoothstep(.5, .78, a * .62 + b * .45), th = smoothstep(.72, .9, a * .5 + b * .55); float o = (s * .5 + th * .9) * smoothstep(0., .1, h) * smoothstep(1., .55, h); gl_FragColor = vec4((uCol * o + vec3(1.) * th * o * .4) * uGain * vPast, 1.); }` });
  const me = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), m); me.frustumCulled = false; me.renderOrder = 17; me.userData.gain = m.uniforms.uGain; return me;
}
// ------------------------------------------------------------------ modelled things: the ram, the hook and its chain
let props = null, loading = null;
export function loadPowerProps() {
  loading ||= fetchModel('/models/power-props.glb?v=2').then(async (buf) => { const g = await new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no)), got = {}; g.scene.traverse((o) => { if (o.isMesh) { keep(o.geometry); keep(o.material); o.material.envMapIntensity = 1.4; for (const k of ['sheep', 'hook', 'link']) if ((o.name + ' ' + o.parent?.name).includes(k)) got[k] = { geo: o.geometry, mat: o.material }; } }); props = got; return true; }).catch((e) => { console.warn('power props', e); return false; });
  return loading;
}
/** The ram a player turns into: looks along -Z, feet at 0. Empty until its file is there. */
export function ram() {
  const g = new THREE.Group(), put = () => { if (!props?.sheep || g.children.length) return; const me = new THREE.Mesh(props.sheep.geo, props.sheep.mat); me.rotation.y = Math.PI; me.castShadow = true; g.add(me); };
  if (props) put(); else loadPowerProps().then(put); return g;
}
const LINKS = 230, _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _z = new THREE.Vector3(0, 1, 0), _r = new THREE.Quaternion();
/** The chain of a grapple from the hand to the hook. userData.tick(from, to, out): out runs 0..1 while the hook is still flying. */
export function chain() {
  if (!props?.link) { loadPowerProps(); return null; } const g = new THREE.Group(), li = new THREE.InstancedMesh(props.link.geo, props.link.mat, LINKS), hk = new THREE.Mesh(props.hook.geo, props.hook.mat); li.frustumCulled = false; li.castShadow = hk.castShadow = true; hk.scale.setScalar(2.1); g.add(li, hk);
  g.userData.tick = (from, to, out, slack) => {
    _a.fromArray(from); _b.fromArray(to).sub(_a).multiplyScalar(out).add(_a); const len = _a.distanceTo(_b), n = Math.min(LINKS, Math.max(2, Math.ceil(len / 0.1))); _d.subVectors(_b, _a).normalize(); hk.position.copy(_b); hk.quaternion.setFromUnitVectors(_z, _d.clone().negate()); li.count = n; const sag = Math.min(0.9, len * 0.05) * slack, st = Math.max(2.1, len / n / 0.046);
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; _p.lerpVectors(_a, _b, t); _p.y -= Math.sin(t * Math.PI) * sag; _q.setFromUnitVectors(_z, _s.copy(_d).setY(_d.y - Math.cos(t * Math.PI) * Math.PI * sag / Math.max(0.5, len)).normalize()).multiply(_r.setFromAxisAngle(_z, i % 2 ? 1.571 : 0)); li.setMatrixAt(i, _m.compose(_p, _q, _s.set(2.1, Math.min(4, st), 2.1))); }
    li.instanceMatrix.needsUpdate = true;
  };
  g.userData.free = () => li.dispose(); return g;
}
// ------------------------------------------------------------------ the eye that watches a marked player (the eye painted on Greek drinking cups)
let eyeTex = null;
export function eyeTexture() {
  if (eyeTex) return eyeTex; const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), almond = (k) => { g.beginPath(); g.moveTo(128 - 112 * k, 146); g.bezierCurveTo(128 - 60 * k, 146 - 78 * k, 128 + 50 * k, 146 - 80 * k, 128 + 112 * k, 146 - 8 * k); g.bezierCurveTo(128 + 60 * k, 146 + 56 * k, 128 - 50 * k, 146 + 58 * k, 128 - 112 * k, 146); g.closePath(); };
  g.lineJoin = g.lineCap = 'round'; almond(1); g.fillStyle = '#15100E'; g.fill(); g.lineWidth = 14; g.strokeStyle = '#15100E'; g.stroke(); almond(0.9); g.fillStyle = '#F4E9D2'; g.fill(); for (const [r, col] of [[41, '#15100E'], [34, '#3a5cff'], [23, '#F4E9D2'], [17, '#15100E']]) { g.beginPath(); g.arc(128, 141, r, 0, TAU); g.fillStyle = col; g.fill(); } g.beginPath(); g.arc(119, 132, 6, 0, TAU); g.fillStyle = '#fff'; g.fill();
  for (const [w, col] of [[26, '#15100E'], [14, '#D4652F']]) { g.beginPath(); g.moveTo(22, 82); g.bezierCurveTo(74, 28, 176, 24, 236, 70); g.lineWidth = w; g.strokeStyle = col; g.stroke(); }
  eyeTex = keep(new THREE.CanvasTexture(c)); eyeTex.colorSpace = THREE.SRGBColorSpace; eyeTex.anisotropy = 4; return eyeTex;
}
/** The eye opens wide over someone and closes in on them. */
export function eye(x, y, z) {
  play('eye', () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: eyeTexture(), transparent: true, depthTest: false, depthWrite: false })); s.renderOrder = 998; return s; }, 0.7, (o) => o.position.set(x, y, z), (o, age, k) => { const e = 1 - Math.pow(1 - Math.min(1, k * 1.7), 3); o.scale.setScalar(3.6 - 2.9 * e); o.position.y = y + 1.5 * e; o.material.opacity = Math.min(1, k * 8) * (1 - Math.max(0, k - 0.75) * 4); });
}
