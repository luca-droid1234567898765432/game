import { test } from 'node:test';
import assert from 'node:assert/strict';
import { move, movementObstacles, createPlayer, halfWidth, stances } from '../shared/movement.js';
import map from '../data/maps/foundry.json' with { type: 'json' };

const walls = movementObstacles(map.boxes);
const spawn = () => createPlayer(map.spawns[0]);
const { speed } = stances.stand;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b);

test('walking speed is independent of direction and frame rate', () => {
  for (const fps of [15, 60, 144]) {
    for (const [forward, right] of [[1, 0], [1, -1], [-1, 1], [0, 1]]) {
      const p = spawn();
      for (let i = 0; i < fps; i++) move(p, { forward, right }, 1 / fps, []);
      close(Math.hypot(p.x, p.z - spawn().z), speed);
    }
  }
});

test('forward and right follow yaw, including when looking up', () => {
  const p = createPlayer({ x: 0, z: 0, yaw: -Math.PI / 2, pitch: 1.45 });
  move(p, { forward: 1 }, 1, []);
  close(p.x, speed);
  close(p.z, 0);
  move(p, { right: 1 }, 1, []);
  close(p.x, speed);
  close(p.z, speed);
});

test('the player slides along a thin wall and stops in a corner', () => {
  const corner = movementObstacles([
    { min: [2, 0, -10], max: [2.05, 4, 10] },
    { min: [-10, 0, -4], max: [10, 2, -3.95] },
  ]);
  const p = createPlayer({ x: 0, z: 0, yaw: 0 });
  move(p, { forward: 1, right: 1 }, 1, corner);
  close(p.x, 2 - halfWidth);
  close(p.z, -speed / Math.SQRT2);
  move(p, { forward: 1, right: 1 }, 3, corner);
  close(p.x, 2 - halfWidth);
  close(p.z, -3.95 + halfWidth);
});

test('the center lane passes under the tower and stops at both perimeter walls', () => {
  const p = spawn();
  move(p, { forward: 1 }, 10, walls);
  close(p.z, -21 + halfWidth);
  move(p, { forward: -1 }, 10, walls);
  close(p.z, 21 - halfWidth);
});

test('the crate beside A blocks movement from spawn', () => {
  const p = spawn();
  move(p, { right: -1 }, 4.3 / speed, walls);
  move(p, { forward: 1 }, 3, walls);
  close(p.z, 10.95 + halfWidth);
});

test('both site entrances admit a standing player and both sills stop one', () => {
  for (const [x, door, window, direction, edge] of [
    [-6, 1.7, -2, -1, -8.3],
    [5, -2, 2.4, 1, 7],
  ]) {
    const p = createPlayer({ x, z: door, yaw: 0 });
    move(p, { right: direction }, 1, walls);
    close(p.x, x + direction * speed);
    const q = createPlayer({ x, z: window, yaw: 0 });
    move(q, { right: direction }, 1, walls);
    close(q.x, edge - direction * halfWidth);
  }
});

test('all spawns, sites and waypoints are on clear floor', () => {
  const points = [...map.spawns, ...map.sites, ...map.waypoints.map(([x, z]) => ({ x, z }))];
  for (const { x, z } of points) {
    assert.ok(Math.abs(x) < map.floor.width / 2 && Math.abs(z) < map.floor.depth / 2);
    assert.ok(!walls.some(b => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1),
      'blocked point at ' + [x, z]);
  }
});
