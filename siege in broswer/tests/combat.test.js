import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameWorld } from '../server/world.js';
import { KEY, RIFLE_ID, TICK_RATE } from '../shared/network.js';
import { resolveLoadout } from '../shared/weapon.js';
import { predictWeapon, sampleSnapshots } from '../client/prediction.js';
import foundry from '../data/maps/foundry.json' with { type: 'json' };
import mode from '../data/mode.json' with { type: 'json' };

const stock = resolveLoadout(RIFLE_ID);
// Keep these low-level shot tests at close range and outside a timed match.
const map = { ...foundry, spawns: [
  { ...foundry.spawns[0], pitch: -0.05 }, { ...foundry.spawns[1], z: 9.5, pitch: -0.05 },
] };
const join = { type: 'join', slots: stock.slots };
const pause = { type: 'pause' };
const fire = KEY.fire;
const hp = mode.startingHealth;

function match(level = map, count = 2) {
  const world = new GameWorld(level, { ...mode, minPlayers: 11, friendlyFire: true });
  for (let i = 0; i < count; i++) assert.ok(world.receive(i, join));
  return world;
}

function input(world, peer, keys, fields = {}) {
  const { player, received } = world.sessions.get(peer);
  return {
    type: 'input', seq: received + 1, keys, yaw: player.yaw, pitch: player.pitch,
    stance: player.stance, lean: player.leanTarget, ...fields,
  };
}

function send(world, peer, keys, fields) {
  const command = input(world, peer, keys, fields);
  assert.ok(world.receive(peer, command));
  return command;
}

function advance(world, ticks) {
  for (let i = 0; i < ticks; i++) world.step();
}

test('only the owner receives exact health and a serializable copy of the weapon', () => {
  const world = match();
  const [a, b] = world.sessions.values();
  const initial = world.personal(a);
  assert.deepEqual(JSON.parse(JSON.stringify(initial)), initial);
  send(world, 0, fire);
  world.step();
  const frame = world.snapshot();
  assert.equal(a.gun.ammo, initial.gun.ammo - 1);
  assert.equal(a.health, hp);
  assert.equal(b.health, hp - stock.stats.damage);
  assert.equal(b.gun.ammo, stock.stats.magazine);
  for (const p of frame.players) {
    assert.equal(p.alive, true);
    assert.ok(!('gun' in p || 'ammo' in p || 'health' in p));
  }
  assert.deepEqual(frame.impacts, []);
});

test('unrecognized state, damage and effect claims are rejected before simulation', () => {
  const world = match();
  for (const claim of [
    { target: 2 }, { damage: 10 }, { hit: true }, { gun: {} }, { reloadLeft: 0 },
    { cooldown: 0 }, { alive: true }, { origin: [] }, { direction: [] }, { tick: 4 },
    { kickPitch: 0 }, { spread: 0 }, { keys: 512 }, { keys: '32' },
  ]) assert.equal(world.receive(0, input(world, 0, fire, claim)), false);
  assert.equal(world.receive(0, { type: 'shoot' }), false);
  world.step();
  const [a, b] = world.sessions.values();
  assert.equal(a.received, 0);
  assert.equal(a.gun.ammo, stock.stats.magazine);
  assert.equal(b.health, hp);
});

test('server checks cover before players, emits a wall mark once and does not repeat a lost input', () => {
  const wall = { min: [-2, 0, 13], max: [2, 3, 14] };
  const world = match({ ...map, boxes: [wall] });
  send(world, 0, fire);
  advance(world, TICK_RATE);
  const [a, b] = world.sessions.values();
  assert.equal(a.gun.ammo, stock.stats.magazine - 1);
  assert.equal(b.health, hp);
  const { impacts } = world.snapshot();
  assert.equal(impacts.length, 1);
  assert.equal(impacts[0].hit.point[2], 14);
  assert.deepEqual(world.snapshot().impacts, []);
});

test('only the nearest living player is hit and dead players stop blocking shots', () => {
  const world = match({ boxes: [], spawns: [
    map.spawns[0], { ...map.spawns[1], z: 6 }, map.spawns[1],
  ] }, 3);
  const [, far, near] = world.sessions.values();
  send(world, 0, fire);
  world.step();
  assert.equal(near.health, hp - stock.stats.damage);
  assert.equal(far.health, hp);
  for (let i = 0; i < 12; i++) {
    send(world, 0, fire);
    world.step();
  }
  assert.equal(near.health, 0);
  assert.equal(far.health, hp);
  advance(world, TICK_RATE);
  send(world, 0, fire);
  world.step();
  assert.equal(far.health, hp - stock.stats.damage);
});

test('head follows lean, standing height clears a crouched player and low aim hits the crouched body', () => {
  for (const fields of [{ lean: -1 }, { stance: 'crouch' }, { stance: 'prone' }]) {
    const world = match();
    const b = world.sessions.get(1);
    send(world, 1, 0, fields);
    advance(world, 40);
    send(world, 0, fire, { pitch: 0 });
    world.step();
    assert.equal(b.health, hp);
    advance(world, TICK_RATE);
    const pitch = fields.stance === 'prone' ? -0.17 : -0.11;
    send(world, 0, fire, { pitch });
    world.step();
    assert.equal(b.health, hp - stock.stats.damage);
  }
});

test('the same tick can eliminate both players and discards their remaining queued inputs', () => {
  const world = match();
  for (let i = 0; i < 13; i++) {
    for (const peer of [0, 1]) send(world, peer, fire);
    if (i === 12) for (const peer of [0, 1]) send(world, peer, KEY.W | fire);
    world.step();
  }
  const frame = world.snapshot();
  assert.deepEqual(sampleSnapshots([frame], frame.tick, 1), []);
  for (const s of world.sessions.values()) {
    assert.equal(s.health, 0);
    assert.equal(s.queue.length, 0);
    assert.equal(s.ack, 14);
    assert.equal(s.gun.ammo, stock.stats.magazine - 3);
  }
});

test('a paused player can die, and resume and late commands cannot revive or move them', () => {
  const world = match();
  const b = world.sessions.get(1);
  assert.ok(world.receive(1, pause));
  for (let i = 0; i < 13; i++) {
    send(world, 0, fire);
    world.step();
  }
  assert.equal(b.health, 0);
  const state = structuredClone(b.player);
  const gun = structuredClone(b.gun);
  assert.ok(world.receive(1, join));
  send(world, 1, KEY.W | fire | KEY.aim, { lean: 1, stance: 'prone' });
  advance(world, TICK_RATE);
  assert.equal(b.health, 0);
  assert.deepEqual(b.player, state);
  assert.deepEqual(b.gun, gun);
  assert.equal(world.sessions.get(0).health, hp);
});

test('server derives attachment damage and rejects simultaneous sprint with aim or fire', () => {
  const world = match();
  const preset = resolveLoadout(RIFLE_ID, { barrel: 'nova' });
  assert.ok(world.receive(0, pause));
  assert.ok(world.receive(0, { ...join, slots: preset.slots }));
  const [a, b] = world.sessions.values();
  for (const key of [fire, KEY.aim]) {
    send(world, 0, KEY.W | KEY.sprint | key);
    world.step();
    assert.equal(a.player.sprinting, false);
  }
  assert.equal(b.health, hp - preset.stats.damage);
  assert.ok(a.gun.aim > 0);
});

test('a queued burst has a fixed cadence, reload uses server time and a loadout change grants no ammo', () => {
  const world = match(map, 1);
  const a = world.sessions.get(0);
  for (let i = 0; i < 30; i++) send(world, 0, fire);
  assert.equal(a.gun.ammo, 30);
  advance(world, 12);
  assert.equal(a.gun.ammo, 28);
  send(world, 0, KEY.reload | fire);
  world.step();
  assert.ok(world.receive(0, pause));
  advance(world, TICK_RATE);
  const slots = { ...stock.slots, grip: 'orbit' };
  assert.ok(world.receive(0, { ...join, slots }));
  assert.equal(a.gun.ammo, 28);
  assert.equal(a.gun.reserve, 90);
  assert.ok(a.gun.reloadLeft > 1);
  advance(world, 65);
  assert.equal(a.gun.reloadLeft, 0);
  assert.equal(a.gun.ammo, 30);
  assert.equal(a.gun.reserve, 88);
});

test('switching sights between ticks resets only the aim transition', () => {
  const world = match(map, 1);
  const a = world.sessions.get(0);
  for (let i = 0; i < 12; i++) {
    send(world, 0, KEY.aim | (i === 11 ? fire : 0));
    world.step();
  }
  const before = { ...a.gun };
  assert.ok(before.aim === 1 && before.cooldown > 0 && before.kickPitch > 0);
  const slots = { ...stock.slots, sight: 'iris' };
  assert.ok(world.receive(0, pause));
  assert.ok(world.receive(0, { ...join, slots }));
  assert.deepEqual(a.gun, { ...before, aim: 0 });
  send(world, 0, KEY.aim);
  world.step();
  assert.equal(a.gun.aim, (1 / TICK_RATE) / a.loadout.stats.aimSeconds);
  send(world, 0, KEY.reload);
  world.step();
  const reloading = { ...a.gun };
  assert.ok(reloading.reloadLeft > 0);
  assert.ok(world.receive(0, pause));
  assert.ok(world.receive(0, join));
  assert.deepEqual(a.gun, { ...reloading, aim: 0 });
});

test('predicted ammo and recoil converge after authoritative correction and input replay', () => {
  const world = match(map, 1);
  const a = world.sessions.get(0);
  let predicted = world.personal(a).gun;
  const pending = [];
  for (let i = 0; i < 90; i++) {
    const cmd = send(world, 0, i < 45 ? fire | KEY.aim : KEY.reload);
    pending.push(cmd);
    predictWeapon(predicted, stock.stats, cmd);
    if (i < 5) continue;
    world.step();
    pending.shift();
    const replay = world.personal(a).gun;
    for (const packet of pending) predictWeapon(replay, stock.stats, packet);
    assert.deepEqual(replay, predicted);
    predicted = replay;
  }
  advance(world, pending.length);
  assert.deepEqual(predicted, a.gun);
});
