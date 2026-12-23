// Fully modelled arenas (maps-fleche.js): a textured model with baked sky and bounce light, a photographed sky that the metal and glass reflect,
// and one real sun whose direction and strength are the ones the light was baked with (art/colosseum.py). world.js hands over to buildHall when
// a map's `visual` says `pbr`. Files, all packed like the other models: <name>.pak (model), <light>.pak (baked light), <sky>.pak (picture), <env>.pak (reflections).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fetchModel } from './modelpack.js';
import { CLOUDS, CLOUD_GLSL } from './firefx.js';
import { stillShadows } from './stillshadow.js';

const LIGHT_TOP = 6; // the brightest value the baked light picture can hold
const FIRE_REACH = 77; // point lights with exactly this reach are the arena's own fires: the baked light already holds them, so on baked surfaces they only add their shine
const cache = new Map();
const once = (key, make) => { if (!cache.has(key)) cache.set(key, make().catch((e) => { console.warn('arena file could not be loaded:', key, e); cache.delete(key); return null; })); return cache.get(key); };

const picture = (url) => once(url, async () => {
  const bmp = await createImageBitmap(new Blob([await fetchModel(url)], { type: 'image/webp' }), { colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
});
const reflections = (url) => once(url, async () => {
  const href = URL.createObjectURL(new Blob([await fetchModel(url)]));
  try { const t = await new RGBELoader().loadAsync(href); t.mapping = THREE.EquirectangularReflectionMapping; return t; } finally { URL.revokeObjectURL(href); }
});
const model = (url) => once(url, async () => (await new Promise(async (ok, no) => { try { new GLTFLoader().parse(await fetchModel(url), '', ok, no); } catch (e) { no(e); } })).scene);

const BAKED_FIRES = THREE.ShaderChunk.lights_fragment_begin
  .replace('PointLight pointLight;', 'PointLight pointLight; vec3 beforeFire;')
  .replace(/(getPointLightInfo\( pointLight[^;]*;)([\s\S]*?RE_Direct\([^;]*;)/, `$1 beforeFire = reflectedLight.directDiffuse; $2 if ( pointLight.distance == ${FIRE_REACH}.0 ) reflectedLight.directDiffuse = beforeFire;`);

/** Baked light already holds the sky's share, so the sky may only add reflections, and those fade where the baked light says little sky is seen. */
function useBakedLight(m, light, seen) {
  m.lightMap = light; m.lightMapIntensity = LIGHT_TOP;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', BAKED_FIRES);
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      #if defined( USE_LIGHTMAP ) && defined( USE_ENVMAP )
        iblIrradiance = vec3( 0.0 );
        float skySeen = clamp( dot( lightMapIrradiance, vec3( 0.333 ) ) / ${seen.toFixed(2)}, 0.12, 1.0 );
        radiance *= skySeen;
        #ifdef USE_CLEARCOAT
          clearcoatRadiance *= skySeen;
        #endif
      #endif`);
  };
  m.customProgramCacheKey = () => 'baked-light' + seen;
}

function skyDome(tex, bright) {
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, gain: { value: bright } }, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // the picture is stored top row first
    fragmentShader: `uniform sampler2D map; uniform float gain; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) * 0.31830989);
        gl_FragColor = vec4(texture2D(map, uv).rgb * gain, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 24), mat);
  m.renderOrder = -20; m.frustumCulled = false;
  return m;
}

const NOISE = `float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }`;
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/** The fires: tongues of flame that always face you, a glow round each, and sparks. list: [x, height, z, size]. */
function buildFires(list) {
  const g = new THREE.Group(), time = { value: 0 }, quad = new THREE.PlaneGeometry(1, 1), at = new THREE.InstancedBufferAttribute(new Float32Array(list.flat()), 4);
  // a big fire is several tongues standing close together
  const tongues = list.flatMap(([x, y, z, s], i) => { const n = Math.max(3, Math.round(s * 4)); return Array.from({ length: n }, (_, k) => { const a = k * 2.4 + i, d = k ? 0.42 * s * Math.sqrt(k / n) : 0; return [x + Math.cos(a) * d, y - 0.06 * s, z + Math.sin(a) * d, s * (k ? 0.58 + 0.3 * ((k * 0.618) % 1) : 1)]; }); }), tongueAt = new THREE.InstancedBufferAttribute(new Float32Array(tongues.flat()), 4);
  const layer = (vert, frag, order, spots = at) => {
    const geo = new THREE.InstancedBufferGeometry(); geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv); geo.setAttribute('at', spots); geo.instanceCount = spots.count;
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { time, uCloud: CLOUDS }, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, vertexShader: `${CLOUD_GLSL} attribute vec4 at; varying vec2 vUv; varying float vSeed; varying float vSize; varying float vPast; uniform float time; void main() { vPast = pastClouds(at.xyz + vec3(0.0, 0.5 * at.w, 0.0)); vUv = uv; vSeed = fract(at.x * 0.37 + at.z * 0.71 + at.w * 3.7) * 40.0; vSize = at.w; vec4 c = viewMatrix * vec4(at.xyz, 1.0); ${vert} gl_Position = projectionMatrix * c; }`, fragmentShader: `varying vec2 vUv; varying float vSeed; varying float vSize; varying float vPast; uniform float time; ${NOISE} void main() { ${frag} gl_FragColor.rgb *= vPast; ${OUT} }` }));
    m.frustumCulled = false; m.renderOrder = order; g.add(m); return m;
  };
  // flames: upright, turned to the camera
  layer(`vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz; c.xyz += vec3(position.x * 1.75 * at.w, 0.0, 0.0) + up * (position.y + 0.42) * 2.3 * at.w; c.z += 0.25 * at.w;`,
    `vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y); float t = time * 1.25 + vSeed;
     float sway = (fbm(vec2(vSeed + p.y * 1.4, t * 0.9)) - 0.47) * 1.5 * p.y; float x = p.x + sway;
     float n = fbm(vec2(x * 2.6 + vSeed, p.y * 2.3 - t * 2.1)), n2 = fbm(vec2(x * 6.0 - vSeed, p.y * 4.6 - t * 3.6));
     float w = mix(0.8, 0.06, pow(p.y, 0.75)) * smoothstep(-0.06, 0.14, p.y); float body = 1.0 - abs(x) / max(w, 0.001);
     float f = body * 0.85 + (n - 0.5) * 2.1 * (0.35 + p.y) + (n2 - 0.5) * 0.9 - p.y * 0.55; f *= smoothstep(1.0, 0.72, p.y) * smoothstep(1.0, 0.8, abs(p.x)); float a = smoothstep(0.02, 0.5, f);
     vec3 col = mix(vec3(1.0, 0.13, 0.015), vec3(1.0, 0.46, 0.08), smoothstep(0.1, 0.55, f)); col = mix(col, vec3(1.0, 0.82, 0.42), smoothstep(0.5, 1.1, f)); gl_FragColor = vec4(col * a * (1.5 + 2.6 * smoothstep(0.3, 1.0, f)), 1.0);`, 6, tongueAt);
  layer('c.xy += position.xy * 5.6 * at.w; c.y += 0.9 * at.w; c.z += 1.3 * at.w;', 'float d = length(vUv - 0.5) * 2.0; float fl = 0.88 + 0.12 * sin(time * 9.0 + vSeed) * sin(time * 5.3 + vSeed * 2.0); gl_FragColor = vec4(vec3(1.0, 0.42, 0.11) * pow(max(0.0, 1.0 - d), 2.6) * 0.15 * fl, 1.0);', 5);
  // sparks: each one's whole path is worked out from its number
  const N = list.map((f) => Math.round(14 + 26 * f[3])), total = N.reduce((a, b) => a + b, 0), pos = new Float32Array(total * 4), rnd = new Float32Array(total * 3); let k = 0;
  list.forEach((f, i) => { for (let q = 0; q < N[i]; q++, k++) { pos.set(f, k * 4); rnd.set([Math.random(), Math.random(), Math.random()], k * 3); } });
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3)); sg.setAttribute('at', new THREE.BufferAttribute(pos, 4)); sg.setAttribute('rnd', new THREE.BufferAttribute(rnd, 3));
  const sparks = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: { time, uCloud: CLOUDS, px: { value: 900 } }, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    vertexShader: `${CLOUD_GLSL} attribute vec4 at; attribute vec3 rnd; uniform float time, px; varying float vA; void main() { float life = fract(time * (0.16 + 0.2 * rnd.z) + rnd.x); float a = rnd.y * 6.283 + life * 2.6 * (rnd.z - 0.5); float r = at.w * (0.12 + 0.5 * rnd.x + life * 0.8);
      vec3 p = at.xyz + vec3(cos(a) * r + life * life * 1.4 * at.w * 0.6, life * (2.6 + 2.8 * rnd.z) * at.w, sin(a) * r); vA = smoothstep(0.0, 0.08, life) * (1.0 - life) * (0.6 + 0.4 * sin(time * 20.0 + rnd.x * 90.0)); vA *= pastClouds(p); vec4 c = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * c; gl_PointSize = clamp(px * (0.018 + 0.03 * rnd.y) / -c.z, 1.0, 9.0); }`,
    fragmentShader: `varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.45, 0.12) * (1.0 - smoothstep(0.2, 1.0, d)) * vA * 3.0, 1.0); ${OUT} }` }));
  sparks.frustumCulled = false; sparks.renderOrder = 7; g.add(sparks);
  // one real light for the great fire (the first in the list): it warms the gods and shines on bronze and marble
  const [x, y, z, s] = list[0], lamp = new THREE.PointLight(0xff8a3c, 0, FIRE_REACH, 1.6); lamp.position.set(x, y + 0.7 * s, z); g.add(lamp);
  return {
    group: g,
    update(now) { const t = now / 1000; time.value = t % 3600; lamp.intensity = lamp.userData.power * (0.9 + 0.07 * Math.sin(t * 11.3) + 0.05 * Math.sin(t * 7.1 + 1) + 0.04 * Math.sin(t * 23.7)); },
    power(w) { lamp.userData.power = w; }, sparks,
    dispose() { quad.dispose(); g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); },
  };
}

/** A part of the arena in the arena's own place, its numbers unpacked, ready to be joined with others. */
function plain(o) {
  const g = new THREE.BufferGeometry(), G = o.geometry; for (const k of ['position', 'normal', 'uv', 'uv1', 'tangent']) { const a = G.attributes[k]; if (!a) continue; const n = a.itemSize, f = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) f[i * n + c] = a.getComponent(i, c); g.setAttribute(k, new THREE.BufferAttribute(f, n)); }
  if (G.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(G.index.array), 1)); else g.setIndex([...Array(G.attributes.position.count).keys()]); return g.applyMatrix4(o.matrixWorld);
}
/** Repeated parts (plants) share one mesh in the file: draw each kind in one go. */
function gatherRepeats(scene) {
  const groups = new Map(), copies = new Map(), out = new THREE.Group(); scene.updateMatrixWorld(true);
  scene.traverse((o) => { if (o.isMesh) { const k = o.geometry.uuid; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); } });
  const alone = new Map(); for (const [k, list] of groups) if (list.length === 1 && !list[0].material.transparent) { const m = list[0].material; if (!alone.has(m)) alone.set(m, []); alone.get(m).push(list[0]); groups.delete(k); }
  for (const [m, list] of alone) { // everything of one material is one piece: a dozen calls to the graphics card instead of two hundred
    const one = list.length > 1 ? mergeGeometries(list.map(plain)) : null; if (one) { const me = new THREE.Mesh(one, m); me.name = m.name; out.add(me); } else for (const a of list) { const me = new THREE.Mesh(a.geometry, m); me.applyMatrix4(a.matrixWorld); me.name = a.name; out.add(me); }
  }
  for (const list of groups.values()) {
    const a = list[0];
    if (list.length === 1) { const m = new THREE.Mesh(a.geometry, a.material); m.applyMatrix4(a.matrixWorld); m.name = a.name; out.add(m); continue; }
    // plants inside the hall and outside it are kept apart: the ones outside never cast shadows and go first on the Fast setting
    for (const inside of [true, false]) {
      const part = list.filter((o) => (Math.max(Math.abs(o.matrixWorld.elements[12]), Math.abs(o.matrixWorld.elements[14])) < 26) === inside); if (!part.length) continue;
      const im = new THREE.InstancedMesh(a.geometry, copies.get(a.material) || copies.set(a.material, a.material.clone()).get(a.material), part.length); /* a material of their own: shared with a single piece it would change programs twice in every picture */ part.forEach((o, i) => im.setMatrixAt(i, o.matrixWorld)); im.name = a.name; im.userData.outside = !inside; im.userData.full = part.length; im.computeBoundingSphere(); out.add(im);
    }
  }
  return out;
}

export function buildHall(parent, map) {
  const v = map.visual, L = v.light, scene = new THREE.Group(); let high = false, renderer = null, gone = false, hall = null;
  parent.add(scene); parent.background = new THREE.Color(map.theme.haze); parent.fog = L.fog ? new THREE.FogExp2(...L.fog) : null;
  const sunDir = new THREE.Vector3(...map.theme.sunDir).normalize();
  const sun = new THREE.DirectionalLight(0xffffff, L.sun); sun.color.setRGB(...L.sunColor);
  sun.position.copy(sunDir).multiplyScalar(90);
  const s = map.size * 1.42 + 2, c = sun.shadow.camera; c.left = c.bottom = -s; c.right = c.top = s; c.near = 20; c.far = 170; c.updateProjectionMatrix();
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2.2;
  scene.add(sun); const shade2 = stillShadows(sun);
  let sky = null; const fires = v.fires ? buildFires(v.fires) : null; if (fires) { fires.power(L.fire || 120); scene.add(fires.group); }
  function shade() {
    if (!hall || !renderer) return;
    const aniso = high ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 2;
    hall.traverse((o) => {
      if (!o.isMesh) return; const m = o.material, glass = m.transparent, leaf = m.alphaTest > 0;
      o.castShadow = high && !glass && !o.userData.outside && m.name !== 'LawnTex'; o.receiveShadow = high && !glass;
      if (o.isInstancedMesh) o.count = high || !o.userData.outside ? o.userData.full : Math.ceil(o.userData.full * 0.45);
      for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k] && m[k].anisotropy !== aniso && !leaf) { m[k].anisotropy = aniso; m[k].needsUpdate = true; }
    });
  }
  const ready = Promise.all([model(v.model), picture(L.map), picture(L.sky), reflections(L.env)]).then(([src, light, skyTex, env]) => {
    if (gone) return null;
    if (env) { parent.environment = env; parent.environmentIntensity = L.envGain; }
    if (skyTex) { sky = skyDome(skyTex, L.skyGain || 1); scene.add(sky); }
    if (!src) return null;
    if (light) { light.channel = 1; light.minFilter = THREE.LinearMipmapLinearFilter; light.generateMipmaps = true; light.needsUpdate = true; }
    hall = gatherRepeats(src);
    hall.traverse((o) => {
      if (!o.isMesh) return; const m = o.material;
      m.side = m.alphaTest > 0 || m.transparent ? THREE.DoubleSide : THREE.FrontSide;
      if (m.transparent) { m.depthWrite = false; o.renderOrder = 2; }
      if (o.geometry.attributes.uv1 && light && !m.lightMap) useBakedLight(m, light, L.seen || 1.1);
    });
    hall.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; }); scene.add(hall); shade(); shade2.refresh();
    return hall;
  });
  return {
    map, sun, ready, pbr: true,
    /** Everybody's shadow for the next picture (main.js, before it is drawn). */
    shadows(r, list) { shade2.draw(r, list); },
    pixelRatio: () => (high ? Math.min(window.devicePixelRatio || 1, 1.5) : 0.8),
    update(now, camera) { if (sky) sky.position.copy(camera.position); if (fires) fires.update(now); },
    setGate() { },
    setQuality(r, q) {
      renderer = r; high = q === 'high';
      r.setPixelRatio(high ? Math.min(window.devicePixelRatio || 1, 1.5) : 0.8);
      r.shadowMap.enabled = high; r.shadowMap.type = THREE.PCFSoftShadowMap; sun.castShadow = high;
      r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = L.exposure;
      sun.shadow.mapSize.set(4096, 4096); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      if (fires) fires.sparks.visible = high; shade(); shade2.refresh();
      parent.traverse((o) => { if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true; });
    },
    // the model, textures and sky stay loaded (the menu and every match share them); only this copy goes
    dispose() { gone = true; parent.remove(scene); parent.environment = null; if (sky) { sky.geometry.dispose(); sky.material.dispose(); } if (sun.shadow.map) sun.shadow.map.dispose(); shade2.dispose(); if (fires) fires.dispose(); if (renderer) { renderer.toneMapping = THREE.NoToneMapping; renderer.toneMappingExposure = 1; } },
  };
}
