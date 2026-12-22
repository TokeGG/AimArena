import fs from 'node:fs'; import * as THREE from 'three'; import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
globalThis.self = globalThis; const b = fs.readFileSync(process.argv[2]);
const n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)); j.images = undefined; j.textures = undefined; j.samplers = undefined; j.extensionsRequired = undefined; for (const m of j.materials) { for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete m[k]; delete m.pbrMetallicRoughness?.baseColorTexture; delete m.pbrMetallicRoughness?.metallicRoughnessTexture; }
let js = Buffer.from(JSON.stringify(j)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]); const rest = b.subarray(20 + n), h = Buffer.alloc(20); b.copy(h, 0, 0, 20); h.writeUInt32LE(20 + js.length + rest.length, 8); h.writeUInt32LE(js.length, 12); const f = Buffer.concat([h, js, rest]);
new GLTFLoader().parse(f.buffer.slice(f.byteOffset, f.byteOffset + f.length), '', (g) => {
  const bones = {}, skins = []; g.scene.traverse((o) => { if (o.isBone) bones[o.name] = o; if (o.isSkinnedMesh) skins.push(o); }); g.scene.updateMatrixWorld(true);
  const box = () => { const q = new THREE.Box3(), v = new THREE.Vector3(); for (const s of skins) for (let i = 0; i < s.geometry.attributes.position.count; i += 3) { s.getVertexPosition(i, v); q.expandByPoint(v.applyMatrix4(s.matrixWorld)); } return [q.min, q.max].map((p) => p.toArray().map((x) => +x.toFixed(3)).join(' ')).join('  to  '); };
  console.log('skinned meshes:', skins.length, 'bones:', Object.keys(bones).length); console.log('at rest:      ', box());
  bones.upperarm_r.rotateX(-1.4); g.scene.updateMatrixWorld(true); console.log('right arm up: ', box()); bones.thigh_l.rotateX(-1); g.scene.updateMatrixWorld(true); console.log('left leg up:  ', box());
}, (e) => { console.error('failed:', e); process.exit(1); });
