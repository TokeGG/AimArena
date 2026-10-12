// A live 3D look at the map being edited (like MMO Arena's 3D map view): orbit with the mouse, the walls follow every edit.
import * as THREE from 'three';
import { Stage } from '/devmodels.js';

const KIND_COLOR = { temple: 0xb9a98a, shield: 0x59b8ff, cover: 0x8a8f9c, low: 0x7a6a52 };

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
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(r.w, r.h, r.d), new THREE.MeshStandardMaterial({ color: KIND_COLOR[r.kind] ?? marble, roughness: 0.8, transparent: r.kind === 'shield', opacity: r.kind === 'shield' ? 0.55 : 1 }));
      mesh.position.set(r.cx, r.h / 2, r.cz); walls.add(mesh);
    }
  };
  stage.show(g, [0, 0, 0], [0, SZ * 1.5, SZ * 1.5]);
  stage.camera.far = SZ * 8; stage.camera.updateProjectionMatrix();
  stage.controls.autoRotate = false;
  stage.tick = rebuild;
  return stage;
}
