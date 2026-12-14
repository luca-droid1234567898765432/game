import { createBuilder } from './geometry.js';
import { addSkyline } from './skyline.js';

const steel = '#38444d';
const trim = '#59636a';
const yellow = '#ffb51b';

function cargo({ block, sign }, box, x, y, z, w, h, d) {
  const crate = box.style === 'crate';
  const body = crate ? '#858275' : '#3a6677';
  const frame = crate ? '#414847' : '#284455';
  block(x, y, z, w, h, d, body, 'metal', box);
  for (const side of [-1, 1]) {
    const face = z + side * d / 2;
    const end = x + side * w / 2;
    for (const top of [-1, 1]) {
      block(x, y + top * (h / 2 - 0.07), z, w + 0.05, 0.14, d + 0.05, frame);
      block(end, y, z + top * d / 2, 0.11, h, 0.11, frame);
    }
    if (crate) {
      for (const n of [-0.29, 0.29]) {
        block(x + n * w, y, z, 0.07, h + 0.025, d + 0.07, frame);
        block(end, y, z + n * d, 0.045, h, 0.065, frame);
      }
      block(x - w * 0.11, y * 1.5, face, w * 0.18, 0.105, 0.02, yellow);
      block(x + w * 0.1, y * 1.5, face, w * 0.11, 0.105, 0.02, '#faf7e9');
      continue;
    }
    // Corrugated sides and four locking bars on each set of end doors.
    const longX = w > d;
    const length = Math.max(w, d);
    const cross = Math.min(w, d);
    const panel = (u, v, wide, high, deep, color) => {
      const normal = side * cross / 2;
      if (longX) block(x + u, y + v, z + normal, wide, high, deep, color);
      else block(x + normal, y + v, z + u, deep, high, wide, color);
    };
    const door = (u, v, wide, high, deep, color) => {
      const normal = side * length / 2;
      if (longX) block(x + normal, y + v, z + u, deep, high, wide, color);
      else block(x + u, y + v, z + normal, wide, high, deep, color);
    };
    for (let u = -length / 2 + 0.23; u < length / 2 - 0.1; u += 0.24) {
      panel(u, 0, 0.11, h - 0.34, 0.065, body);
    }
    for (const offset of [-0.86, -0.32, 0.32, 0.86]) {
      door(offset, 0, 0.04, h - 0.16, 0.135, '#c0c1b5');
      door(offset, -0.4, 0.19, 0.07, 0.16, trim);
    }
    for (const v of [-0.91, -0.54, 0, 0.54, 0.91]) {
      door(0, v, cross, 0.065, 0.07, frame);
    }
    door(0, 0, 0.07, h, 0.084, frame);
    door(-0.6, 0.7, 0.29, 0.13, 0.03, yellow);
    if (!longX && side === 1) sign(x + 0.58, y + 0.72, face + 0.026, 0.37, '17', '#f3ead3');
  }
}

function structure(builder, box, sites) {
  const { block, sign } = builder;
  const { min, max, style } = box;
  const [w, h, d] = max.map((v, i) => v - min[i]);
  const [x, y, z] = max.map((v, i) => (v + min[i]) / 2);
  const roof = max[1];
  if (style === 'crate' || style === 'container') {
    cargo(builder, box, x, y, z, w, h, d);
    return;
  }
  if (style === 'lookout') {
    block(x, y, z, w, h, d, '#20384b');
    block(x, roof, z, w + 0.65, 0.22, d + 0.65, steel);
    block(x, min[1], z, w + 0.24, 0.3, d + 0.24, trim);
    for (const side of [-1, 1]) {
      for (let i = -3; i <= 3; i++) block(x + i * w / 6, y, z + side * d / 2, 0.1, h, 0.15, steel);
      for (let i = -1; i <= 1; i++) block(x + side * w / 2, y, z + i * d / 4, 0.15, h, 0.1, steel);
      block(x, y + 0.54, z + side * d / 2, w, 0.07, 0.1, trim);
    }
    block(x - 1.25, roof + 0.5, z, 2.7, 1, 2.9, trim);
    block(x - 1.25, roof + 1, z, 2.9, 0.1, 3.1, steel);
    for (const [offset, height] of [[-2.5, 4.4], [-1.9, 2.6], [2, 2.8]]) {
      block(x + offset, roof + height / 2, z, 0.065, height, 0.065, steel);
      block(x + offset, roof + height * 0.68, z, 0.93, 0.045, 0.045, steel);
      block(x + offset, roof + height, z, 0.09, 0.16, 0.09, '#f44122');
    }
    return;
  }

  block(x, y, z, w, h, d, style === 'pier' ? '#abaeac' : '#ffffff', 'concrete', box);
  if (style === 'pier') {
    block(x, 0.58, z, w + 0.026, 0.16, d + 0.026, yellow);
    return;
  }
  if (style === 'wall') {
    if (roof >= 3) block(x, roof, z, w + 0.025, 0.085, d + 0.025, trim);
    return;
  }
  if (style === 'tower') {
    block(x, roof - 0.22, z, w + 0.45, 0.38, d + 0.45, steel);
    // Extend the trim a centimetre below the concrete to avoid coincident faces.
    block(x, min[1] + 0.11, z, w + 0.1, 0.24, d + 0.1, steel);
    for (const side of [-1, 1]) {
      const front = z + side * (d / 2 + 0.018);
      sign(x + side * 1.65, y, front, 3.15, '03', '#343c43', 0, side > 0 ? 0 : Math.PI);
      block(x - 1.67 * side, y, front, 2.2, h - 0.45, 0.028, yellow);
      for (let i = 0; i < 10; i++) {
        block(x - 1.67 * side, y + 0.77 - i * 0.125, front + side * 0.06, 1.67, 0.095, 0.11, steel);
      }
    }
    return;
  }

  const site = sites.find(s => s.name === box.site);
  const direction = Math.sign(site.x);
  const exterior = Math.sign(z);
  const front = z + exterior * d / 2;
  const signWidth = Math.min(4.7, h * 0.88);
  block(x, roof, z, w + 0.3, 0.18, d + 0.3, steel);
  block(x, roof - 0.18, z, w + 0.1, 0.12, d + 0.1, trim);
  block(x, 0.72, z, w + 0.02, 1.44, d + 0.02, '#626b70', 'concrete');
  block(x, 1.32, z, w + 0.04, 0.23, d + 0.04, site.color);
  const sx = x - direction * (w / 2 - signWidth / 2 - 0.48);
  sign(sx, h * 0.59, front + exterior * 0.024, signWidth,
    site.name, site.color, direction * exterior, exterior > 0 ? 0 : Math.PI);
  // Exposed conduit, a narrow canopy and a safety railing along the parapet.
  for (const u of [0, 0.17]) {
    block(x + direction * (w / 2 - 0.46 - u), h / 2, front, 0.1, h, 0.15, trim);
  }
  const railZ = front - exterior * 0.38;
  for (const dy of [0.55, 1]) block(x, roof + dy, railZ, w, 0.05, 0.05, steel);
  for (let i = 0; i <= 6; i++) block(x - w / 2 + w * i / 6, roof + 0.5, railZ, 0.06, 1, 0.06, steel);
  block(x + direction, roof + 0.72, z - exterior * 0.4, 3.25, 1.44, 1.5, trim);
  for (let i = 0; i < 8; i++) block(x + direction, roof + 0.2 + i * 0.15, z + exterior * 0.36, 2.85, 0.085, 0.1, steel);
}

export function buildFoundry(scene, map) {
  const builder = createBuilder(scene, map.boxes);
  const { ground, block, finish } = builder;
  ground(map.floor.width, map.floor.depth);
  for (const box of map.boxes) structure(builder, box, map.sites);

  // Flush painted lines mark the central route and the two site footprints.
  for (const site of map.sites) {
    const { x, z, size, color } = site;
    for (const side of [-1, 1]) {
      block(x, 0, z + side * size / 2, size, 0.014, 0.12, color);
      block(x + side * size / 2, 0, z, 0.12, 0.014, size, color);
    }
  }
  for (const side of [-1, 1]) {
    block(side * 2.65, 0, 14.4, 0.1, 0.012, 12.8, yellow);
    block(side * 8.45, 0, 8, 11.7, 0.012, 0.1, yellow);
    block(side * 1.94, 0, -13.7, 0.09, 0.012, 11.8, yellow);
    for (let i = 0; i < 9; i++) {
      block(side * 2.93, 0, 9 + i * 1.34, 0.19, 0.012, 0.08, '#fff3d6');
    }
  }
  addSkyline(builder, map.scenery);
  finish();
}
