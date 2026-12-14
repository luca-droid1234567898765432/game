import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceMap } from '../shared/hitscan.js';
import { createPlayer, move, movementObstacles, pose, toggleLean, toggleStance } from '../shared/movement.js';
import map from '../data/maps/foundry.json' with { type: 'json' };

const forward = [0, 0, -1];
const walls = movementObstacles(map.boxes);

test('closest surface wins regardless of input order, including axis-parallel rays', () => {
  const near = { min: [-1, 0, -5], max: [1, 3, -4] };
  const far = { min: [-3, 0, -10], max: [3, 2, -9] };
  for (const boxes of [[near, far], [far, near]]) {
    const hit = traceMap([0, 1, 0], forward, boxes, 50);
    assert.deepEqual(hit, { point: [0, 1, -4], normal: [0, 0, 1], distance: 4 });
    assert.equal(traceMap([2, 1, 0], forward, boxes, 50).distance, 9);
    assert.equal(traceMap([2, 1, 0], forward, boxes, 8), null);
    assert.equal(traceMap([0, 1, -12], forward, boxes, 50), null);
  }
});

test('downward rays reach the floor, upward rays can miss, and the central door is open', () => {
  const floor = traceMap([0, 1, 0], [0, -0.8, -0.6], [], 20);
  assert.equal(floor.distance, 1.25);
  assert.deepEqual(floor.normal, [0, 1, 0]);
  assert.equal(traceMap([0, 1, 18], [0, 1, 0], map.boxes, 110), null);
  assert.equal(traceMap([0, 1, 18], forward, map.boxes, 110).point[2], -21);
});

test('standing, crouching, and leaning use the actual eye relative to container 17', () => {
  const p = createPlayer({ x: 1.91, z: 6, yaw: 0 });
  const trace = () => traceMap(pose(p, walls).eye, forward, map.boxes, 110);
  assert.equal(trace().point[2], 5.3);
  toggleLean(p, -1);
  move(p, {}, 0.5, walls);
  assert.ok(trace().distance > 10);
  toggleStance(p, 'crouch', walls);
  move(p, {}, 0.5, walls);
  assert.equal(trace().point[2], 5.3);
});

test('a ray crosses the open portion of the B window but stops on its sill', () => {
  const trace = y => traceMap([5, y, 2.4], [1, 0, 0], map.boxes, 110);
  assert.equal(trace(1.64).point[0], 21);
  assert.equal(trace(1.06).point[0], 7);
  assert.equal(trace(0.36).point[0], 7);
});
