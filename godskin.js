// How a skin is drawn (skins.js says which ones there are). One program for every god and every skin, chosen by numbers: a second one would have to be built by the graphics card in the middle of a match.
// Statues (marble, bronze, obsidian, night sky, gold) are worked out from the model itself. Outfits give the god's own cloth, leather, metal and hair other colours; which spot is which comes from a small
// picture per god (models/god-<name>-parts.webp: red the main cloth, green the second cloth and leather, blue the metal, all three the hair, black the skin, made by art/god_parts.py).
import * as THREE from 'three';
import { skinFor, STYLE } from './skins.js';

const clock = { value: 0 }, dot = (() => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; t.userData.shared = true; return t; })();
export const tickSkins = (now) => { clock.value = (now / 1000) % 600; };
// Clouds of chance for veins, rust and stars. Two layers of a solid block of noise lie in red and green, so one look into the picture gives a point in space: worked out in the shader instead, the graphics card
// needed seconds longer to build the program, and the first match froze on it.
const noise = (() => {
  const N = 256, a = new Uint8Array(N * N), d = new Uint8Array(N * N * 4); let s = 1234567; for (let i = 0; i < a.length; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; a[i] = s >>> 24; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; d[i] = a[y * N + x]; d[i + 1] = a[((y + 239) % N) * N + (x + 37) % N]; d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; t.userData.shared = true; return { value: t };
})();
const parts = new Map();
/** The picture that tells cloth from metal from hair on this god (black until it is there). */
function partsOf(god) {
  if (parts.has(god)) return parts.get(god); const u = { value: dot }; parts.set(god, u);
  new THREE.TextureLoader().load(`/models/god-${god}-parts.webp?v=1`, (t) => { t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.userData.shared = true; u.value = t; }, undefined, () => parts.delete(god));
  return u;
}
// how bright each part is on the model itself (cloth, second cloth, metal, hair; art/god_parts.py prints them): a new colour is laid over the folds and scratches, not painted flat
export const BRIGHT = { zeus: [0.543, 0.056, 0.222, 0.403], poseidon: [0.035, 0.033, 0.106, 0.022], athena: [0.491, 0.025, 0.303, 0.011], hades: [0.026, 0.018, 0.073, 0.004], artemis: [0.019, 0.012, 0.161, 0.238] };
// Every skin draws on the same few things, worked out once: clouds n, veins v, grain f and scattered points (tw, ph: chance per little cube). How fine they are comes from PATTERN; the branches only mix colours.
// (With a pattern of its own in every branch the program took the graphics card eight times as long to build.)
const PATTERN = { 1: [4, 5, 0.035, 60, 1], 2: [7, 1, 0.01, 60, 1], 3: [1, 3.4, 0.018, 1, 1], 4: [2.6, 1, 0.01, 3.1, 120], 5: [1, 1, 0.01, 90, 1] }; // by style: clouds, veins, how wide the veins are, grain, points (all per metre)
const MOVING = { 0: [1, 1, 0.01, 1, 1], 1: [1, 4, 0.012, 1, 1], 2: [9.7, 1, 0.01, 9, 46], 3: [1, 3.6, 0.02, 1, 1], 4: [1, 1, 0.01, 1, 95], 5: [1, 6, 0.03, 1, 130] }; // the same for what moves in an outfit's cloth
const HEAD = `varying vec3 vSk; uniform int uSk, uSkGlow; uniform float uSkT, uSkC; uniform vec3 uDye[4], uSkLight; uniform vec4 uRef, uSkS; uniform sampler2D uParts, uSkNoise;
float sk1(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float sk2(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 n = textureLod(uSkNoise, (i.xy + vec2(37., 239.) * i.z + f.xy + .5) / 256., 0.).rg; return mix(n.x, n.y, f.z); }
float sk3(vec3 p){ return sk2(p) * .55 + sk2(p * 2.1) * .27 + sk2(p * 4.3) * .18; }
vec4 skLit;`;
const PAINT = `#include <metalnessmap_fragment>
skLit = vec4(0.);
if (uSk > 0) { vec3 b = diffuseColor.rgb, p = vSk, w = vec3(0.);
  #ifdef USE_MAP
    w = textureLod(uParts, vMapUv, 0.).rgb;
  #endif
  float L = dot(b, vec3(.3, .59, .11)), g = smoothstep(.35, .7, metalnessFactor), d = pow(clamp(L * 2.2, 0., 1.), .45), flick = floor(uSkT * 7.);
  vec3 flow = uSkGlow == 2 ? vec3(.4, .5, .3) * uSkT : vec3(0.), q = p * uSkS.y; q.y += uSkGlow == 1 ? flick * .37 : uSkGlow == 3 ? uSkT * -.04 : 0.;
  float n = sk3(p * uSkS.x - flow), v = 1. - smoothstep(0., uSkS.z, abs(sk3(q + sk2(q * 1.7) * 1.6) - .5)), f = sk2(p * uSkS.w + flow), tw = sk1(floor(p * uSkC)), ph = sk1(floor(p * uSkC) + 5.);
  if (uSk == 1) { float k = v * .55 + (1. - smoothstep(0., .03, abs(n - .52))) * .22; vec3 m = mix(vec3(.80, .77, .71), vec3(.92, .90, .86), n) * (.34 + .72 * d); m = mix(m, vec3(.30, .31, .34), k * .75); diffuseColor.rgb = mix(m, vec3(1., .70, .28) * (.5 + .6 * d), g); roughnessFactor = mix(.34, .24, g); metalnessFactor = g; }
  else if (uSk == 2) { float k = smoothstep(.5, .72, n + (1. - d) * .42 - .05); vec3 m = mix(vec3(.30, .14, .05), vec3(.80, .47, .20), d); diffuseColor.rgb = mix(m, vec3(.17, .42, .36) * (.6 + .7 * f), k * .85); roughnessFactor = mix(.3, .85, k); metalnessFactor = 1. - k * .85; }
  else if (uSk == 3) { diffuseColor.rgb = mix(vec3(.012, .012, .017) * (1. + 1.2 * d), vec3(1., .66, .22), max(v, g * .92)); roughnessFactor = mix(.13, .26, max(v, g)); metalnessFactor = max(v, g); skLit = vec4(1., .42, .06, v * .22); }
  else if (uSk == 4) { diffuseColor.rgb = mix(mix(vec3(.010, .016, .055), vec3(.05, .03, .13), n) * (.5 + 1.1 * d), vec3(.62, .72, .95) * (.4 + .6 * d), g); roughnessFactor = .38; metalnessFactor = g * .6; float s = step(.985, tw) * smoothstep(.42, 0., length(fract(p * uSkC) - .5)) * (.6 + .4 * sin(uSkT * 2. + ph * 900.)); skLit = vec4(vec3(.75, .85, 1.) * s * 1.6 + vec3(.12, .07, .38) * smoothstep(.5, .8, n) * .55 + vec3(.02, .10, .22) * smoothstep(.55, .85, f) * .6, 1.); }
  else if (uSk == 5) { diffuseColor.rgb = mix(vec3(.62, .30, .07), vec3(1., .74, .30), d) * (.85 + .2 * f); roughnessFactor = mix(.30, .17, d) + .08 * f; metalnessFactor = 1.; }
  else if (uSk == 8) { float hi = max(b.r, max(b.g, b.b)), sa = (hi - min(b.r, min(b.g, b.b))) / max(hi, .001), e = smoothstep(.88, .985, dot(normalize(b + .0001), normalize(uSkLight))) * smoothstep(.2, .5, hi) * smoothstep(.45, .7, sa); skLit = vec4(b / max(hi, .001) * uSkLight, e * (1.5 + .5 * sin(uSkT * 2.4 + p.y * 7.))); diffuseColor.rgb *= 1. - .5 * e; } // a legend: what is painted as light shines
  else { // an outfit, or (7) a weapon: only its metal takes the colour
    if (uSk == 7) w = vec3(0., 0., g);
    float h = min(w.r, min(w.g, w.b)); vec4 a = vec4(max(vec3(0.), w - h), h) * step(0., vec4(uDye[0].r, uDye[1].r, uDye[2].r, uDye[3].r)), r = L / max(uRef, .004), k = .22 + .8 * pow(min(r, 3.), vec4(.62)); k.z = .45 + .62 * pow(r.z, .55); a = clamp(a, 0., 1.);
    b = mix(b, max(uDye[0], 0.) * k.x, a.x); b = mix(b, max(uDye[1], 0.) * k.y, a.y); b = mix(b, max(uDye[2], 0.) * k.z, a.z); b = mix(b, max(uDye[3], 0.) * k.w, a.w); diffuseColor.rgb = b; roughnessFactor = mix(roughnessFactor, .3, a.z * .5);
    float c = a.x + a.y * .5, e = 0.;
    if (uSkGlow == 1) e = c * (v * (.25 + 1.6 * step(.45, sk1(vec3(flick, 3., 1.))) * (.5 + .5 * sk1(vec3(flick, 7., 2.)))) + .05);
    else if (uSkGlow == 2) e = c * smoothstep(.05, 0., abs(f - n)) * .42 + a.z * step(.965, tw) * (.5 + .5 * sin(uSkT * 1.7 + ph * 40.)) * 1.3;
    else if (uSkGlow == 3) e = c * v * (.55 + .35 * sin(uSkT * 2.2 + p.y * 9.));
    else if (uSkGlow == 4) e = c * step(.988, tw) * (.45 + .55 * sin(uSkT * 1.5 + ph * 60.)) * 1.2 + a.z * .02;
    else if (uSkGlow == 5) { e = c * v * .3 + c * step(.984, tw) * .5; roughnessFactor = mix(roughnessFactor, .22, v * c * .8); }
    skLit = vec4(uSkLight, max(e, 0.)); }
}`;
/** Give a god's material (or a weapon's) the skin of `look`. `weapon`: there is no picture of its parts, only its metal takes the colour. */
export function dress(mat, look, weapon = false) {
  const s = skinFor(look?.model, look?.skin), bare = !weapon && s.kind === 'outfit' && /_hand$/.test(mat.name) /* bare hands stay skin */, dye = weapon && s.kind === 'legend' ? ['', '', s.arm[0], ''] : s.dye || ['', '', '', ''], col = (c) => (c ? new THREE.Color(c) : new THREE.Color(-1, -1, -1)), was = mat.onBeforeCompile, pat = (s.style === STYLE.DYED && !weapon ? MOVING[s.glow || 0] : PATTERN[s.style]) || MOVING[0];
  const U = { uSk: { value: weapon && (s.kind === 'outfit' || s.kind === 'legend') ? 7 : bare ? 0 : s.kind === 'legend' && s.light && look.body ? 8 : s.style }, uSkGlow: { value: weapon || bare ? 0 : s.glow || 0 }, uSkT: clock, uSkNoise: noise, uSkS: { value: new THREE.Vector4(...pat) }, uSkC: { value: pat[4] }, uDye: { value: dye.map((c, i) => (weapon && i !== 2 ? col('') : col(c))) }, uSkLight: { value: col(s.light || '#ffffff') }, uRef: { value: new THREE.Vector4(...(weapon ? [0.2, 0.2, 0.16, 0.2] : BRIGHT[look?.model] || BRIGHT.zeus)) }, uParts: s.style === STYLE.DYED && !weapon ? partsOf(look.model) : { value: dot } };
  mat.onBeforeCompile = (sh, r) => {
    was.call(mat, sh, r); Object.assign(sh.uniforms, U); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSk;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSk = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}`).replace('#include <metalnessmap_fragment>', PAINT).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += skLit.rgb * skLit.a;');
  };
  const key = mat.customProgramCacheKey; mat.customProgramCacheKey = () => key.call(mat) + '|skin'; mat.userData.skin = s.id; return mat;
}
