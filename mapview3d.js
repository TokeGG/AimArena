// A live 3D look at the map being edited (like MMO Arena's 3D map view): orbit with the mouse, the walls follow every edit.
import * as THREE from 'three';
import { Stage } from '/devmodels.js';

const KIND_COLOR = { temple: 0xb9a98a, shield: 0x59b8ff, cover: 0x8a8f9c, low: 0x7a6a52, ramp: 0xc9b57a, walkway: 0x6fa5a0 };
/** A wedge from the ground (or y0) up to h, rising toward `ramp` ('px' | 'nx' | 'pz' | 'nz'); centred on (0, 0). */
function wedge(r) {
  const x0 = -r.w / 2, x1 = r.w / 2, z0 = -r.d / 2, z1 = r.d / 2, lo = r.y0 || 0;
  const u = (x, z) => { const a = r.ramp === 'px' ? (x - x0) / r.w : r.ramp === 'nx' ? (x1 - x) / r.w : r.ramp === 'pz' ? (z - z0) / r.d : (z1 - z) / r.d; return lo + (r.h - lo) * a; };
  const C = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], P = (i, up) => [C[i][0], up ? u(C[i][0], C[i][1]) : 0, C[i][1]];
  const quads = [[P(0, 1), P(3, 1), P(2, 1), P(1, 1)], [P(0, 0), P(1, 0), P(2, 0), P(3, 0)]];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quads.push([P(i, 0), P(j, 0), P(j, 1), P(i, 1)]); }
  const pos = []; for (const q of quads) for (const k of [0, 1, 2, 0, 2, 3]) pos.push(...q[k]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}

/** `getRows()` returns the current wall rows ({kind,cx,cz,w,d,h}); `m` is the map definition (size, theme, spawns, hazards). */
export function mapView3D(m, getRows, size = 520) {
  const stage = new Stage(size);
  const SZ = m.size;
  const th = m.theme || {};
  const marble = th.marble ?? 0x8c8a96, floorHex = typeof th.floor === 'string' ? th.floor : '#4a4458';
  stage.scene.background = new THREE.Color(th.haze ?? 0x141018);
  stage.renderer.setClearColor(th.haze ?? 0x141018);
  const g = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SZ * 2, SZ * 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(floorHex), roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; g.add(floor);
  const grid = new THREE.GridHelper(SZ * 2, SZ * 2 / 5, 0x000000, 0x000000); grid.material.opacity = 0.18; grid.material.transparent = true; grid.position.y = 0.01; g.add(grid);
  for (const h of m.hazards || []) { const d = new THREE.Mesh(new THREE.CircleGeometry(h.r, 36), new THREE.MeshBasicMaterial({ color: 0xff5a1a })); d.rotation.x = -Math.PI / 2; d.position.set(h.x, 0.03, h.z); g.add(d); }
  const spawn = (x, z, c) => { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.06, 20), new THREE.MeshBasicMaterial({ color: c })); s.position.set(x, 0.05, z); g.add(s); };
  for (const s of m.spawns || []) { spawn(s.x, s.z, 0x3b82ff); spawn(-s.x, -s.z, 0xff5436); }
  for (const s of m.ffaSpawns || []) spawn(s.x, s.z, 0x5be08d);
  const walls = new THREE.Group(); g.add(walls);
  // this stage's own lights are bright; add a sun with shadows so heights read
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(SZ * 0.6, SZ * 1.2, SZ * 0.4); g.add(sun);
  let sig = '';
  const rebuild = () => {
    const rows = getRows();
    const s = JSON.stringify(rows);
    if (s === sig) return; sig = s;
    for (const c of [...walls.children]) { walls.remove(c); c.geometry.dispose(); c.material.dispose(); }
    for (const r of rows) {
      const mat = new THREE.MeshStandardMaterial({ color: KIND_COLOR[r.kind] ?? marble, roughness: 0.8, transparent: r.kind === 'shield', opacity: r.kind === 'shield' ? 0.55 : 1 });
      if (r.ramp) { const mesh = new THREE.Mesh(wedge(r), mat); mesh.position.set(r.cx, 0, r.cz); walls.add(mesh); continue; }
      const lo = r.y0 || 0; // a walkway floats from y0 up to h
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(r.w, r.h - lo, r.d), mat);
      mesh.position.set(r.cx, lo + (r.h - lo) / 2, r.cz); walls.add(mesh);
    }
  };
  stage.show(g, [0, 0, 0], [0, SZ * 1.5, SZ * 1.5]);
  stage.camera.far = SZ * 8; stage.camera.updateProjectionMatrix();
  stage.controls.autoRotate = false;
  stage.tick = rebuild;
  return stage;
}
