import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameWorld } from '../server/world.js';
import { KEY, TICK_RATE, PISTOL_ID, RIFLE_ID } from '../shared/network.js';
import { resolveLoadout } from '../shared/weapon.js';
import { sideOf } from '../shared/rounds.js';
import mode from '../data/mode.json' with { type: 'json' };
import map from '../data/maps/foundry.json' with { type: 'json' };

const join = { type: 'join', slots: resolveLoadout(RIFLE_ID).slots };
const pause = { type: 'pause' };
const ticks = n => n / TICK_RATE;
const testLevel = {
  ...map, boxes: [],
  spawns: [
    { x: -12, z: 1, pitch: -0.2, yaw: 0 },
    { x: -12, z: -1, pitch: -0.2, yaw: Math.PI },
    ...map.spawns.slice(2),
  ],
};
const rules = {
  ...mode, buySeconds: ticks(2), roundSeconds: ticks(90), bombSeconds: ticks(45),
  plantSeconds: ticks(4), defuseSeconds: ticks(5), resultSeconds: ticks(3), matchResultSeconds: ticks(6),
};
function start(level = testLevel, options = {}) {
  const world = new GameWorld(level, { ...rules, ...options });
  assert.ok(world.receive(0, join));
  assert.ok(world.receive(1, join));
  world.step();
  assert.equal(world.rounds.phase, 'buy');
  return world;
}

function advance(world, n) {
  for (let i = 0; i < n; i++) world.step();
}

function send(world, peer, keys) {
  const s = world.sessions.get(peer);
  const { yaw, pitch, stance, leanTarget } = s.player;
  assert.ok(world.receive(peer, {
    type: 'input', seq: s.received + 1, keys, yaw, pitch, stance, lean: leanTarget,
  }));
}

function hold(world, peer, keys, count) {
  for (let i = 0; i < count; i++) {
    send(world, peer, keys);
    world.step();
  }
}

function order(world, choices = {}, weapon = RIFLE_ID) {
  return { type: 'buy', serial: world.rounds.serial, slots: { ...join.slots, ...choices }, weapon };
}

test('both teams spawn on opposite ends, freeze during buy and begin together', () => {
  const world = new GameWorld(map);
  world.receive(0, join);
  advance(world, 65);
  assert.equal(world.rounds.phase, 'warmup');
  for (let i = 1; i < 10; i++) world.receive(i, join);
  world.step();
  const players = [...world.sessions.values()];
  assert.equal(new Set(players.map(p => p.spawn)).size, 10);
  for (const s of players) {
    assert.equal(s.team, s.id % 2 ? 0 : 1);
    assert.equal(Math.sign(s.player.z), s.team ? -1 : 1);
    assert.equal(s.health, mode.startingHealth);
    assert.equal(s.loadout.weapon, PISTOL_ID);
  }
  const initial = structuredClone(players[0].player);
  send(world, 0, KEY.W | KEY.fire);
  advance(world, mode.buySeconds * TICK_RATE);
  assert.equal(world.rounds.phase, 'live');
  assert.deepEqual(players[0].player, initial);
  assert.equal(players[0].gun.ammo, 12);
  hold(world, 0, KEY.W, 1);
  assert.ok(players[0].player.z < initial.z);
});

test('the server prices and replaces an order, refuses excess spending, forged or stale orders and free swaps', () => {
  const world = start();
  const s = world.sessions.get(0);
  const choice = order(world, { sight: 'iris' });
  for (const bad of [{ price: 1 }, { money: 9000 }, { slots: { ...choice.slots, grip: 'iris' } },
    { serial: '1' }, { weapon: 'constructor' }, { stats: {} }, { team: 1 }]) {
    assert.equal(world.receive(0, { ...choice, ...bad }), false);
  }
  assert.equal(s.money, mode.startingMoney);
  assert.ok(world.receive(0, pause));
  assert.ok(world.receive(0, choice));
  assert.equal(s.loadout.weapon, RIFLE_ID);
  assert.equal(s.money, 300);
  world.receive(0, choice);
  world.receive(0, order(world, { sight: 'iris', barrel: 'nova' }));
  assert.equal(s.money, 300);
  assert.equal(s.loadout.slots.barrel, null);
  world.receive(0, order(world, { grip: 'flux' }, PISTOL_ID));
  assert.equal(s.money, mode.startingMoney - 250);
  world.receive(0, { ...join, slots: choice.slots });
  assert.equal(s.loadout.weapon, PISTOL_ID);
  assert.equal(s.loadout.slots.sight, null);
  advance(world, 2);
  world.receive(0, choice);
  world.receive(0, pause);
  world.receive(0, { ...join, slots: choice.slots });
  assert.equal(s.loadout.weapon, PISTOL_ID);
  assert.equal(s.loadout.slots.grip, 'flux');
  advance(world, 93);
  world.receive(0, choice);
  assert.equal(s.loadout.weapon, PISTOL_ID);
  assert.equal(s.paid, 0);
  assert.equal(s.money, mode.startingMoney - 250 + mode.rewards.loss);
});

test('plant and defuse require the proper side, held input and the server position', () => {
  const world = start();
  const [a, b] = world.sessions.values();
  advance(world, 2);
  hold(world, 1, KEY.use, 6);
  assert.equal(b.useTicks, 0);
  hold(world, 0, KEY.use, 3);
  hold(world, 0, 0, 1);
  assert.equal(a.useTicks, 0);
  hold(world, 0, KEY.use, 2);
  hold(world, 0, KEY.use | KEY.W, 1);
  assert.equal(a.useTicks, 0);
  hold(world, 0, KEY.use, 3);
  world.receive(0, pause);
  world.receive(0, join);
  assert.equal(a.useTicks, 0);
  hold(world, 0, KEY.use, 3);
  advance(world, 2);
  assert.equal(a.useTicks, 3);
  hold(world, 0, KEY.use, 1);
  assert.equal(world.rounds.phase, 'planted');
  assert.equal(world.rounds.bomb.site, 'A');
  assert.equal(world.rounds.bomb.z, a.player.z);
  assert.equal(a.money, mode.startingMoney + mode.rewards.plant);
  assert.equal(world.rounds.left, 45);
  hold(world, 0, KEY.use, 6);
  assert.equal(a.useTicks, 0);
  hold(world, 1, KEY.use, 5);
  assert.equal(world.rounds.result.reason, 'Bomb defused');
  assert.deepEqual(world.rounds.scores, [0, 1]);
  assert.equal(b.money, mode.startingMoney + mode.rewards.win + mode.rewards.defuse);
  assert.equal(a.money, mode.startingMoney + mode.rewards.plant + mode.rewards.loss);
});

test('out-of-site, obstructed and distant objective actions do not complete', () => {
  const outside = start(map);
  advance(outside, 2);
  hold(outside, 0, KEY.use, 10);
  assert.equal(outside.rounds.phase, 'live');
  for (const level of [
    { ...testLevel, boxes: [{ min: [-14, 0, -0.1], max: [-10, 3, 0.1] }] },
    { ...testLevel, spawns: [testLevel.spawns[0], { ...testLevel.spawns[1], z: -6 }] },
  ]) {
    const world = start(level);
    advance(world, 2);
    hold(world, 0, KEY.use, 4);
    hold(world, 1, KEY.use, 6);
    assert.equal(world.rounds.phase, 'planted');
    assert.equal(world.sessions.get(1).useTicks, 0);
  }
});

test('plant on B replaces the timer, eliminating attackers cannot stop detonation', () => {
  const world = start({ ...testLevel, spawns: testLevel.spawns.map(p => ({ ...p, x: 12 })) });
  world.receive(1, order(world));
  advance(world, 2);
  hold(world, 0, KEY.use, 4);
  assert.equal(world.rounds.bomb.site, 'B');
  hold(world, 1, KEY.fire, 13);
  assert.equal(world.sessions.get(0).health, 0);
  assert.equal(world.rounds.phase, 'planted');
  advance(world, 32);
  assert.deepEqual(world.rounds.scores, [1, 0]);
  assert.equal(world.rounds.result.reason, 'Bomb detonated');
  assert.equal(world.sessions.get(1).reward, mode.rewards.kill + mode.rewards.loss);
});

test('elimination pays exactly once and round reset restores both lives, ammo and spawns', () => {
  const world = start();
  const [a, b] = world.sessions.values();
  world.receive(0, order(world));
  advance(world, 2);
  hold(world, 0, KEY.fire, 13);
  assert.equal(b.health, 0);
  assert.deepEqual(world.rounds.scores, [1, 0]);
  assert.equal(a.reward, mode.rewards.win + mode.rewards.kill);
  assert.equal(a.gun.ammo, 27);
  assert.equal(a.gun.kickPitch, 0);
  assert.ok(a.gun.sinceShot > 0.075);
  assert.equal(b.reward, mode.rewards.loss);
  const paid = a.money;
  hold(world, 0, KEY.fire, 3);
  assert.equal(a.money, paid);
  assert.equal(b.health, mode.startingHealth);
  assert.equal(a.loadout.weapon, PISTOL_ID);
  assert.equal(a.gun.ammo, 12);
  assert.equal(a.queue.length, 0);
  assert.equal(world.rounds.number, 2);
  assert.equal(world.rounds.phase, 'buy');
});

test('late connections spectate until next round, without payout or extra lives', () => {
  const world = start();
  advance(world, 2);
  world.receive(2, join);
  const observer = world.sessions.get(2);
  assert.equal(observer.health, 0);
  assert.equal(observer.participating, false);
  hold(world, 2, KEY.fire | KEY.W, 5);
  world.receive(2, pause);
  world.receive(2, join);
  assert.equal(observer.health, 0);
  world.remove(0);
  world.step();
  assert.equal(world.rounds.result.winner, 1);
  assert.equal(observer.money, mode.startingMoney);
  advance(world, 3);
  assert.equal(observer.health, mode.startingHealth);
  assert.equal(observer.participating, true);
});

test('side swap preserves scores, loss bonuses grow and reaching the target ends and restarts a match', () => {
  const world = start(testLevel, { roundTarget: 3, swapAfter: 2, roundSeconds: ticks(1) });
  const [a, b] = world.sessions.values();
  advance(world, 3);
  assert.equal(a.reward, mode.rewards.loss);
  assert.equal(world.rounds.result.reason, 'Time expired');
  advance(world, 6);
  assert.equal(a.reward, mode.rewards.loss + mode.rewards.lossStep);
  advance(world, 3);
  assert.deepEqual(world.rounds.scores, [0, 2]);
  assert.equal(sideOf(world.rounds, a.team), 'defend');
  assert.equal(a.player.z, -1);
  assert.equal(b.player.z, 1);
  advance(world, 15);
  assert.equal(world.rounds.phase, 'match');
  assert.deepEqual(world.rounds.scores, [3, 2]);
  assert.ok(a.money <= mode.maxMoney && b.money <= mode.maxMoney);
  advance(world, 6);
  assert.equal(world.rounds.phase, 'buy');
  assert.equal(world.rounds.number, 1);
  assert.equal(a.money, mode.startingMoney);
  assert.deepEqual(world.rounds.scores, [0, 0]);
});

test('allies block shots without damage or kill rewards, and a pistol requires another press', () => {
  const spawns = testLevel.spawns.slice();
  spawns[3] = { x: -12, z: 0, yaw: 0 };
  const world = start({ ...testLevel, spawns });
  world.receive(2, join);
  const [a, b, ally] = world.sessions.values();
  advance(world, 2);
  hold(world, 0, KEY.fire, 23);
  assert.equal(a.gun.ammo, 11);
  advance(world, 4);
  hold(world, 0, KEY.fire, 1);
  assert.equal(a.gun.ammo, 11);
  hold(world, 0, 0, 1);
  hold(world, 0, KEY.fire, 1);
  assert.equal(a.gun.ammo, 10);
  assert.equal(b.health, mode.startingHealth);
  assert.equal(ally.health, mode.startingHealth);
  assert.equal(a.reward, 0);
});

test('a player leaving buy restores warmup, emptying the server clears the match', () => {
  const world = start();
  world.remove(1);
  world.step();
  assert.equal(world.rounds.phase, 'warmup');
  assert.equal(world.sessions.get(0).loadout.weapon, RIFLE_ID);
  world.receive(3, join);
  advance(world, 3);
  assert.equal(world.rounds.phase, 'live');
  world.remove(0);
  world.remove(3);
  assert.equal(world.rounds.phase, 'warmup');
  assert.equal(world.rounds.number, 0);
});

test('late spectators see only opponents visible to their assigned ally, with no hidden impacts', () => {
  const level = { ...testLevel, boxes: [{ min: [-14, 0, -0.1], max: [-10, 3, 0.1] }] };
  const world = start(level);
  advance(world, 2);
  world.receive(2, join);
  const [ally, enemy, observer] = world.sessions.values();
  hold(world, 1, KEY.fire, 1);
  const frame = world.snapshot();
  const filtered = world.frameFor(observer, frame);
  assert.equal(filtered.watching, ally.id);
  assert.equal(filtered.count, 3);
  assert.deepEqual(filtered.players.map(p => p.id), [ally.id, observer.id]);
  assert.equal(filtered.impacts.length, 0);
  assert.equal(world.frameFor(enemy, frame).impacts.length, 1);
  assert.equal(world.receive(2, { type: 'spectate', step: 1, id: enemy.id }), false);
  assert.equal(world.receive(2, { type: 'spectate', step: 0 }), false);
  assert.ok(world.receive(2, { type: 'spectate', step: 1 }));
  assert.equal(observer.watching, ally.id);
  const clear = start();
  advance(clear, 2);
  clear.receive(2, join);
  const late = clear.sessions.get(2);
  assert.equal(clear.frameFor(late, clear.snapshot()).players.length, 3);
  clear.sessions.get(0).player.yaw = Math.PI;
  assert.equal(clear.frameFor(late, clear.snapshot()).players.length, 2);
});

test('eliminated spectators can only cycle living teammates and see no opponents when alone', () => {
  const world = start();
  world.receive(2, join);
  world.receive(3, join);
  world.receive(4, join);
  world.receive(1, order(world));
  advance(world, 2);
  hold(world, 1, KEY.fire, 13);
  const [dead, enemy, first, , second] = world.sessions.values();
  assert.equal(dead.health, 0);
  const observe = () => world.frameFor(dead, world.snapshot());
  assert.equal(observe().watching, first.id);
  assert.ok(world.receive(0, { type: 'spectate', step: -1 }));
  assert.equal(observe().watching, second.id);
  world.remove(4);
  assert.equal(observe().watching, first.id);
  world.remove(2);
  assert.equal(observe().watching, null);
  assert.ok(!observe().players.some(p => p.team === enemy.team));
});
