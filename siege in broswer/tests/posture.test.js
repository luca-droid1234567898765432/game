import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createPlayer, halfWidth, headHalfSize, move, movementObstacles, pose, stances,
  toggleLean, toggleStance,
} from '../shared/movement.js';
import config from '../data/movement.json' with { type: 'json' };
import map from '../data/maps/foundry.json' with { type: 'json' };

const player = () => createPlayer({ x: 0, z: 0, yaw: 0 });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b);

test('C and Z toggle, switch directly, and change eye, head, body and speed together', () => {
  const p = player();
  for (const [key, expected] of [
    ['crouch', 'crouch'], ['prone', 'prone'], ['prone', 'stand'],
    ['prone', 'prone'], ['crouch', 'crouch'], ['crouch', 'stand'],
  ]) {
    toggleStance(p, key, []);
    move(p, {}, 0.5, []);
    assert.equal(p.stance, expected);
    const { height, speed } = stances[expected];
    const { head, body, eye } = pose(p, []);
    close(eye[1], height - headHalfSize);
    close(head.max[1], height);
    close(head.min[1], body.max[1]);
    close(body.min[1], 0);
    const before = p.z;
    move(p, { forward: 1 }, 1, []);
    close(before - p.z, speed);
  }
});

test('rapid reversals change height and lean progressively even without walking', () => {
  const p = player();
  toggleStance(p, 'prone', []);
  toggleLean(p, -1);
  move(p, {}, 0.08, []);
  const first = pose(p, []);
  assert.ok(p.height < stances.stand.height && p.height > stances.crouch.height);
  assert.ok(p.lean < 0 && p.lean > -1);
  toggleStance(p, 'prone', []);
  toggleLean(p, 1);
  assert.deepEqual(pose(p, []), first);
  move(p, {}, 0.5, []);
  close(p.height, stances.stand.height);
  close(p.lean, 1);
  close(p.x, 0);
  close(p.z, 0);
});

test('Q/E toggles shift the head and roll with yaw while feet stay planted', () => {
  for (const stance of ['stand', 'crouch', 'prone']) {
    for (const yaw of [0, 0.35, -Math.PI / 2]) {
      const p = player();
      p.yaw = yaw;
      if (stance !== 'stand') toggleStance(p, stance, []);
      for (const [key, side] of [[-1, -1], [1, 1], [1, 0]]) {
        toggleLean(p, key);
        move(p, {}, 0.5, []);
        const { eye, head, body, roll } = pose(p, []);
        close(eye[0], Math.cos(yaw) * side * stances[stance].leanDistance);
        close(eye[2], -Math.sin(yaw) * side * stances[stance].leanDistance);
        close(roll, -side * stances[stance].leanDegrees * Math.PI / 180);
        for (let i = 0; i < 3; i++) close(eye[i], (head.min[i] + head.max[i]) / 2);
        close(body.min[0], -halfWidth);
        close(body.max[2], halfWidth);
      }
    }
  }
});

test('the head stops at a corner even when turning or changing stance at full lean', () => {
  const p = player();
  const walls = movementObstacles([{ min: [halfWidth, 0, -1], max: [1, 1.42, 1] }]);
  toggleLean(p, 1);
  move(p, {}, 0.3, walls);
  // Standing eyes can pass above this low crate. Crouched eyes cannot.
  close(pose(p, walls).eye[0], stances.stand.leanDistance);
  toggleStance(p, 'crouch', walls);
  for (let i = 0; i < 20; i++) {
    move(p, {}, 0.02, walls);
    const { head } = pose(p, walls);
    assert.ok(head.min[1] >= 1.42 || head.max[0] <= halfWidth + 1e-8);
  }
  p.yaw = Math.PI / 4;
  close(pose(p, walls).head.max[0], halfWidth);
  p.yaw = Math.PI / 2;
  close(pose(p, walls).eye[2], -stances.crouch.leanDistance);
});

test('only prone fits under a low beam, and standing up there is rejected', () => {
  const p = player();
  const obstacles = movementObstacles([{ min: [-3, 0.7, -4], max: [3, 2, -1] }]);
  toggleStance(p, 'crouch', obstacles);
  move(p, { forward: 1 }, 1, obstacles);
  close(p.z, -1 + halfWidth);
  toggleStance(p, 'prone', obstacles);
  move(p, { forward: 1 }, 1, obstacles);
  assert.ok(p.z < -1);
  toggleStance(p, 'prone', obstacles);
  toggleStance(p, 'crouch', obstacles);
  assert.equal(p.stance, 'prone');
  move(p, { forward: 1 }, 4, obstacles);
  assert.ok(p.z < -4 - halfWidth);
  assert.equal(p.stance, 'prone');
  toggleStance(p, 'prone', obstacles);
  move(p, {}, 0.5, obstacles);
  close(p.height, stances.stand.height);
});

test('sprint requires forward input, standing height and a centered view', () => {
  const p = player();
  const run = { forward: 1, sprint: true };
  move(p, run, 1, []);
  close(-p.z, config.sprintSpeed);
  assert.ok(p.sprinting);
  move(p, { right: 1, sprint: true }, 1, []);
  close(p.x, stances.stand.speed);
  assert.ok(!p.sprinting);
  toggleLean(p, -1);
  move(p, run, 1, []);
  assert.ok(!p.sprinting);
  toggleLean(p, -1);
  for (const key of ['crouch', 'prone']) {
    toggleStance(p, key, []);
    move(p, {}, 0.5, []);
    const before = p.z;
    move(p, run, 1, []);
    close(before - p.z, stances[key].speed);
    assert.ok(!p.sprinting);
  }
});

test('Foundry window admits standing lean but blocks the head when prone', () => {
  const walls = movementObstacles(map.boxes);
  const p = createPlayer({ x: 7 - halfWidth, z: 2.4, yaw: 0 });
  toggleLean(p, 1);
  move(p, {}, 0.2, walls);
  assert.ok(pose(p, walls).eye[0] > 7);
  toggleStance(p, 'prone', walls);
  move(p, { right: 1 }, 1, walls);
  close(pose(p, walls).head.max[0], 7);
  close(p.x, 7 - halfWidth);
});
