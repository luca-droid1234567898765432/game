import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSurfaces, stencil } from './surfaces.js';

// Bake the static scene into a few draw calls. Dimensions are always metres.
export function createBuilder(scene, boxes) {
  const surfaces = createSurfaces();
  const batches = new Map();

  // Approximate contact shadows in the vertex colors of the floor and walls.
  // This is calculated once and needs no per-frame postprocessing.
  function occlusion(x, y, z, ownBox) {
    // Squaring also handles floating-point rounding just below floor level.
    let distance = ownBox ? Math.min(1, y * y) : 1;
    for (const box of boxes) {
      if (box === ownBox) continue;
      const { min, max } = box;
      const dx = Math.max(0, min[0] - x, x - max[0]);
      const dz = Math.max(0, min[2] - z, z - max[2]);
      const dy = Math.max(0, min[1] - y, y - max[1]);
      distance = Math.min(distance, dx * dx + dy * dy + dz * dz);
    }
    return 1 - 0.65 * (1 - Math.sqrt(distance)) ** 3;
  }

  function collect(geom, color, surface, ownBox) {
    const { position, uv, normal } = geom.attributes;
    const colors = new Float32Array(position.count * 3);
    const tint = new THREE.Color(color);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      if (surface === 'concrete' || surface === 'pavement') {
        const horizontal = Math.abs(normal.getY(i)) > 0.5;
        const u = Math.abs(normal.getX(i)) > 0.5 ? z : x;
        const v = horizontal ? z : y;
        const tile = surface === 'pavement' ? 6 : 4;
        uv.setXY(i, (u + 0.74) / tile, (v + 0.02) / tile);
      }
      const shade = ownBox || surface === 'pavement' ? occlusion(x, y, z, ownBox) : 1;
      colors[i * 3] = tint.r * shade;
      colors[i * 3 + 1] = tint.g * shade;
      colors[i * 3 + 2] = tint.b * shade;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (!batches.has(surface)) batches.set(surface, []);
    batches.get(surface).push(geom);
  }

  function ground(width, depth) {
    const mesh = new THREE.PlaneGeometry(width, depth, width * 5, depth * 5);
    mesh.rotateX(-Math.PI / 2);
    collect(mesh, '#ffffff', 'pavement');
  }

  function block(x, y, z, w, h, d, color, surface = 'metal', ownBox = null) {
    const segments = (length) => ownBox ? Math.ceil(length * 3) : 1;
    const shape = new THREE.BoxGeometry(w, h, d, segments(w), segments(h), segments(d));
    shape.translate(x, y, z);
    collect(shape, color, surface, ownBox);
  }

  function beam(a, b, width, color, round = false) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const axis = end.clone().sub(start);
    const shape = round
      ? new THREE.CylinderGeometry(width / 2, width / 2, axis.length(), 14)
      : new THREE.BoxGeometry(width, axis.length(), width);
    shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), axis.normalize()));
    shape.translate(...start.lerp(end, 0.5).toArray());
    collect(shape, color, 'metal');
  }

  function sign(x, y, z, width, label, color, arrow = 0, angle = 0) {
    const key = [label, color, arrow].join('/');
    if (!surfaces[key]) surfaces[key] = stencil(label, color, arrow);
    const plane = new THREE.PlaneGeometry(width, width * 2 / 3);
    plane.rotateY(angle);
    plane.translate(x, y, z);
    collect(plane, '#ffffff', key);
  }

  function finish() {
    for (const [surface, shapes] of batches) {
      const printed = surface.includes('/');
      const material = new THREE.MeshLambertMaterial({
        map: surfaces[surface], vertexColors: true, alphaTest: printed ? 0.4 : 0,
      });
      const mesh = new THREE.Mesh(mergeGeometries(shapes), material);
      mesh.receiveShadow = true;
      mesh.castShadow = surface !== 'pavement' && !printed;
      scene.add(mesh);
      for (const shape of shapes) shape.dispose();
    }
    batches.clear();
  }
  return { ground, block, beam, sign, finish };
}
