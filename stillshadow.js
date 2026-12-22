// Shadows for less. The arena and its light never move, so its shadows are drawn once and kept (three.js would draw all of it again for every picture). Each frame only the spots where somebody stood are put back
// and everybody is drawn in again where they are now, as a light version of their body (knight.js LODs) and their weapon.
import * as THREE from 'three';

const MOST = 24, REACH = 2.1; // people at a time; metres round a person that their shadow, weapon included, can touch
const skin = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), hard = skin.clone();
/** The shadow shape of a built player: a stand-in for every solid mesh in `group`, on the same bones. */
function shapeOf(group) {
  const out = []; group.traverse((o) => {
    if (!o.isMesh || !o.userData.shade) return; const m = o.isSkinnedMesh ? new THREE.SkinnedMesh(o.geometry, skin) : new THREE.Mesh(o.geometry, hard); if (o.isSkinnedMesh) m.bind(o.skeleton, o.bindMatrix);
    m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false; m.frustumCulled = false; m.userData.of = o; const lod = o.geometry.userData.lod; if (lod) m.onBeforeRender = () => o.geometry.setDrawRange(...lod[lod.length - 1]); out.push(m);
  }); return out;
}
/** Mark what throws a shadow through this module instead of three.js. */
export function throwsShadow(group) { group.traverse((o) => { if (o.isMesh && o.castShadow) { o.castShadow = false; o.userData.shade = true; } }); }

export function stillShadows(sun) {
  let still = null, stale = 2, was = []; const people = new THREE.Scene(), patches = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), v = new THREE.Vector3(), quad = new Float32Array(MOST * 18), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(quad, 3)); people.matrixWorldAutoUpdate = true;
  const VS = 'void main() { gl_Position = vec4(position.xy, 0., 1.); }', put = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: VS, fragmentShader: '#include <packing>\nuniform sampler2D t; void main() { vec4 c = texelFetch(t, ivec2(gl_FragCoord.xy), 0); gl_FragColor = c; gl_FragDepth = unpackRGBAToDepth(c); }', depthFunc: THREE.AlwaysDepth }), patch = new THREE.Mesh(geo, put); patch.frustumCulled = false; patches.add(patch);
  const rect = (i, x0, y0, x1, y1) => { quad.set([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0], i * 18); };
  return {
    /** The arena or the setting changed: draw its shadows again with the next picture. */
    refresh() { stale = 2; was = []; },
    /** Before the picture is drawn. list: what stands in the arena, [{ group, x, y, z }], hidden ones left out. Its matrices must be up to date. */
    draw(r, list) {
      if (!r.shadowMap.enabled) return; r.shadowMap.autoUpdate = false; const map = sun.shadow.map;
      if (stale) { if (stale === 2 || !map) { r.shadowMap.needsUpdate = true; stale = 1; return; } } // three.js draws the arena's own with this picture; they are copied before the next
      const old = r.getRenderTarget(), clear = r.autoClear, tm = r.toneMapping; r.autoClear = false; r.toneMapping = THREE.NoToneMapping;
      if (stale) {
        const { width, height } = map; if (!still || still.width !== width) { still?.dispose(); still = new THREE.WebGLRenderTarget(width, height, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }); }
        put.uniforms.t.value = map.texture; put.depthTest = put.depthWrite = false; rect(0, -1, -1, 1, 1); geo.setDrawRange(0, 6); geo.attributes.position.needsUpdate = true; r.setRenderTarget(still); r.render(patches, cam); put.uniforms.t.value = still.texture; put.depthTest = put.depthWrite = true; stale = 0;
      }
      r.setRenderTarget(map); const S = sun.shadow.camera, half = REACH / S.right;
      if (was.length) { was.forEach(([x, y, h], i) => rect(i, x - h, y - h, x + h, y + h)); geo.setDrawRange(0, was.length * 6); geo.attributes.position.needsUpdate = true; r.render(patches, cam); }
      was = []; people.clear();
      for (const p of list) { if (was.length >= MOST) break; const own = p.shape ||= shapeOf(p.group); for (const m of own) { m.matrixWorld.copy(m.userData.of.matrixWorld); people.add(m); } v.set(p.x, p.y + 1, p.z).project(S); was.push([v.x, v.y, half * (p.size || 1)]); }
      if (was.length) r.render(people, S);
      r.setRenderTarget(old); r.autoClear = clear; r.toneMapping = tm;
    },
    dispose() { still?.dispose(); geo.dispose(); put.dispose(); },
  };
}
