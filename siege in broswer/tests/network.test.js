import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { allowedOrigin, bindPeer } from '../server/index.js';
import { GameWorld } from '../server/world.js';
import { Rooms } from '../server/rooms.js';
import { simulateInput, RIFLE_ID, KEY, TICK_RATE, STEP } from '../shared/network.js';
import { resolveLoadout } from '../shared/weapon.js';
import { halfWidth, stances } from '../shared/movement.js';
import { reconcile, sampleSnapshots } from '../client/prediction.js';
import map from '../data/maps/foundry.json' with { type: 'json' };
import mode from '../data/mode.json' with { type: 'json' };

const stock = resolveLoadout(RIFLE_ID);
const join = { type: 'join', slots: stock.slots };
const input = (seq, changes = {}) => ({
  type: 'input', seq, keys: KEY.W, yaw: 0, pitch: 0, stance: 'stand', lean: 0, ...changes,
});
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b);

test('the WebSocket host and origin must match the actual listener', () => {
  const allowed = (host, origin = 'http://' + host, localAddress = '127.0.0.1') =>
    allowedOrigin({ headers: { host, origin }, socket: { localPort: 5174, localAddress } });
  assert.ok(allowed('127.0.0.1:5174'));
  assert.ok(allowed('localhost:5174'));
  assert.ok(allowed('[::1]:5174', 'http://[::1]:5174', '::1'));
  assert.ok(allowed('127.0.0.1:5174', 'http://127.0.0.1:5174', '::ffff:127.0.0.1'));
  assert.ok(!allowed('unrelated.example:5174'));
  assert.ok(!allowed('localhost:5000'));
  assert.ok(!allowed('127.0.0.1:5174', 'http://unrelated.example:5174'));
  assert.ok(!allowed('localhost:5174', 'https://localhost:5174'));
  assert.ok(!allowed('localhost:5174', 'null'));
});

test('a rejected socket immediately drops its queued inputs and frees its spawn', () => {
  const peer = new EventEmitter();
  peer.readyState = WebSocket.OPEN;
  peer.send = () => {};
  peer.terminate = () => { peer.readyState = WebSocket.CLOSING; };
  const rooms = new Rooms(map, () => {});
  const world = rooms.quick.world;
  bindPeer(peer, rooms);
  peer.emit('message', JSON.stringify(join), false);
  peer.emit('message', JSON.stringify(input(1)), false);
  const old = world.sessions.get(peer);
  assert.equal(old.queue.length, 1);
  peer.emit('message', JSON.stringify(input(2, { x: 100 })), false);
  assert.equal(peer.readyState, WebSocket.CLOSING);
  assert.equal(world.sessions.size, 0);
  world.step();
  assert.equal(old.ack, 0);
  assert.ok(world.receive('another', join));
  assert.equal(world.sessions.get('another').spawn, old.spawn);
  peer.emit('close');
  assert.equal(world.sessions.size, 1);
});

test('two connections get distinct spawns and identity, with independent acks and removal', () => {
  const world = new GameWorld(map, { ...mode, minPlayers: 3 });
  assert.ok(world.receive('a', join));
  assert.ok(world.receive('b', join));
  const [a, b] = world.snapshot().players;
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.z, b.z);
  world.receive('b', input(1, { yaw: b.yaw, stance: 'crouch', lean: 1 }));
  world.step();
  const [unchanged, moved] = world.snapshot().players;
  assert.deepEqual(unchanged, a);
  assert.ok(moved.z > b.z && moved.height < b.height && moved.lean > 0);
  assert.equal(moved.ack, 1);
  world.remove('a');
  assert.deepEqual(world.snapshot().players, [moved]);
  assert.ok(world.receive('c', join));
  const next = world.snapshot().players[1];
  assert.notEqual(next.id, a.id);
  assert.equal(next.z, a.z);
});

test('state claims, invalid controls and out-of-order packets do not enter the simulation', () => {
  const world = new GameWorld(map);
  assert.equal(world.receive('a', input(1)), false);
  assert.ok(world.receive('a', join));
  const initial = world.snapshot().players;
  for (const bad of [
    null, [], {}, join, { type: 'pause', x: 1 }, input(2), input(0), input(1.5),
    ...[
      { health: 8 }, { ammo: 100 }, { x: 4 }, { id: 2 }, { hits: [] },
      { speedScale: 4 }, { seconds: 1 }, { height: 0.2 }, { yaw: 4 },
      { pitch: Infinity }, { pitch: null }, { yaw: '0' }, { keys: 512 }, { keys: -1 },
      { keys: 2.5 }, { lean: true }, { lean: 2 }, { stance: 'constructor' }, { stance: [] },
    ].map(fields => input(1, fields)),
  ]) assert.equal(world.receive('a', bad), false);
  world.step();
  assert.deepEqual(world.snapshot().players, initial);
  assert.ok(world.receive('a', input(1)));
  assert.equal(world.receive('a', input(1)), false);
});

test('packet bursts cannot advance the server clock or exceed one step per tick', () => {
  const world = new GameWorld(map);
  world.receive('a', join);
  for (let i = 1; i <= 300; i++) assert.ok(world.receive('a', input(i)));
  const first = world.snapshot().players[0];
  assert.equal(first.z, map.spawns[0].z);
  const step = stances.stand.speed * stock.stats.speedScale * STEP;
  world.step();
  close(world.snapshot().players[0].z, first.z - step);
  for (let i = 0; i < 100; i++) world.step();
  const end = world.snapshot().players[0];
  assert.equal(end.ack, 300);
  close(first.z - end.z, 12 * step);
  world.step();
  assert.deepEqual(world.snapshot().players[0], end);
});

test('only allowed attachment IDs set movement speed, which is computed server-side', () => {
  const world = new GameWorld(map);
  for (const extra of [{ grip: 'hush' }, { extra: null }, { grip: ['orbit'] }, { barrel: 'toString' }]) {
    assert.equal(world.receive('a', { ...join, slots: { ...join.slots, ...extra } }), false);
  }
  assert.equal(world.receive('a', { ...join, speed: 100 }), false);
  const set = resolveLoadout(RIFLE_ID, { grip: 'orbit', suppressor: 'veil' });
  assert.ok(world.receive('a', { type: 'join', slots: set.slots }));
  for (let i = 1; i <= TICK_RATE; i++) {
    world.receive('a', input(i));
    world.step();
  }
  close(map.spawns[0].z - world.snapshot().players[0].z, stances.stand.speed * set.stats.speedScale);
});

test('pause discards pending inputs and resume does not reset position or sequence', () => {
  const world = new GameWorld(map);
  world.receive('a', join);
  world.receive('a', input(1));
  world.step();
  const p = world.snapshot().players[0];
  world.receive('a', input(2));
  assert.ok(world.receive('a', { type: 'pause' }));
  assert.equal(world.receive('a', input(3)), false);
  world.step();
  assert.ok(world.receive('a', join));
  assert.deepEqual(world.snapshot().players[0], { ...p, ack: 2 });
  assert.equal(world.receive('a', input(1)), false);
  assert.ok(world.receive('a', input(3)));
});

test('immediate pause drops movement but lets the last crouch and lean settle', () => {
  const world = new GameWorld(map);
  world.receive('a', join);
  world.receive('a', input(1, { stance: 'crouch', lean: -1 }));
  world.receive('a', { type: 'pause' });
  for (let i = 0; i < 30; i++) world.step();
  const p = world.snapshot().players[0];
  assert.equal(p.z, map.spawns[0].z);
  assert.equal(p.height, stances.crouch.height);
  assert.equal(p.lean, -1);
});

test('prediction replays only unacknowledged inputs and converges after a correction', () => {
  const world = new GameWorld(map);
  world.receive('a', join);
  const local = world.snapshot().players[0];
  const pending = [];
  for (let i = 1; i <= 100; i++) {
    const packet = input(i, { stance: i > 45 ? 'crouch' : 'stand', lean: i > 65 ? -1 : 0 });
    pending.push(packet);
    world.receive('a', packet);
    simulateInput(local, packet, world.obstacles, stock.stats.speedScale);
    if (i > 6) world.step();
  }
  const predicted = local.z;
  local.z = -500;
  local.yaw = 1.3;
  reconcile(local, world.snapshot().players[0], pending, world.obstacles, stock.stats.speedScale);
  assert.equal(pending.length, 6);
  close(local.z, predicted);
  close(local.yaw, 1.3);
  for (let i = 0; i < 6; i++) world.step();
  const truth = world.snapshot().players[0];
  reconcile(local, truth, pending, world.obstacles, stock.stats.speedScale);
  assert.equal(pending.length, 0);
  close(local.z, truth.z);
  close(local.height, truth.height);
  close(local.lean, truth.lean);
});

test('server collision prevents sprinting past the back wall', () => {
  const world = new GameWorld(map);
  world.receive('a', join);
  for (let i = 1; i <= 500; i++) {
    world.receive('a', input(i, { keys: KEY.W | KEY.sprint }));
    world.step();
  }
  close(world.snapshot().players[0].z, -21 + halfWidth);
});

test('remote snapshots interpolate the short rotation, exclude self and stop at the last sample', () => {
  const p = { id: 2, x: 0, z: 4, pitch: 0, yaw: Math.PI - 0.1, lean: 0, height: 1.8 };
  const frames = [
    { tick: 4, players: [{ id: 1 }, p] },
    { tick: 6, players: [{ id: 1 }, { ...p, x: 2, yaw: -Math.PI + 0.1, height: 1.2, lean: -1 }] },
  ];
  const sample = sampleSnapshots(frames, 5, 1);
  assert.equal(sample.length, 1);
  close(sample[0].x, 1);
  close(sample[0].height, 1.5);
  close(sample[0].lean, -0.5);
  close(sample[0].yaw, Math.PI);
  close(sampleSnapshots(frames, 10, 1)[0].x, 2);
});
