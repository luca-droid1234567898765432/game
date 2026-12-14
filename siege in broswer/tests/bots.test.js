import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rooms } from '../server/rooms.js';
import { navigation, distance, point } from '../server/navigation.js';
import { sight } from '../server/bots.js';
import { KEY, TICK_RATE, PISTOL_ID, RIFLE_ID } from '../shared/network.js';
import { interaction } from '../shared/rounds.js';
import { createPlayer } from '../shared/movement.js';
import map from '../data/maps/foundry.json' with { type: 'json' };
import config from '../data/bots.json' with { type: 'json' };
import mode from '../data/mode.json' with { type: 'json' };

function setup() {
  const packets = new Map();
  const hub = new Rooms(map, (peer, packet) => {
    assert.equal(typeof peer, 'string', 'no network packets for bot sessions');
    packets.set(peer, packet);
  });
  function send(data, peer = 'host') {
    assert.equal(hub.receive(peer, data), true);
    return packets.get(peer);
  }
  function room(settings) {
    const { code } = send({ type: 'createRoom', name: 'Alex' });
    for (const [key, value] of Object.entries(settings)) {
      assert.equal(send({ type: 'option', key, value }).settings[key], value);
    }
    return hub.rooms.get(code);
  }
  function advance(ticks) {
    for (let i = 0; i < ticks; i++) hub.step();
  }
  return { send, room, hub, packets, advance };
}

const start = { type: 'start' };
const solo = { type: 'botMatch', difficulty: 'medium' };
const bots = world => [...world.sessions.values()].filter(s => s.bot);

test('solo is private 5v5, owns nine bots, and releases the entire world when the human exits', () => {
  const { hub, send, advance, packets } = setup();
  const joined = send(solo);
  assert.equal(joined.bots, 9);
  assert.equal(joined.count, 10);
  const room = hub.membership.get('host');
  const world = room.world;
  const roster = [...world.sessions.values()];
  assert.equal(roster.filter(p => !p.team).length, 5);
  assert.equal(new Set(roster.map(s => s.id)).size, 10);
  assert.equal(new Set(roster.map(s => s.spawn)).size, 10);
  assert.equal(hub.membership.size, 1);
  assert.equal(hub.quick.world.sessions.size, 0);
  assert.equal(send({ type: 'joinRoom', name: 'New', code: room.code }, 'guest').type, 'roomError');
  advance(2);
  const snapshot = packets.get('host');
  assert.equal(snapshot.players.filter(p => p.bot).length, 9);
  assert.ok(snapshot.players.every(p => !Object.hasOwn(p, 'goal') && !Object.hasOwn(p, 'level')));
  hub.remove('host');
  assert.equal(hub.rooms.size + hub.membership.size, 0);
  hub.step();
  assert.equal(world.tick, 2);
});

test('bot commands reject client-controlled settings, player state and guest changes', () => {
  const { hub, room, send } = setup();
  for (const data of [
    { ...solo, difficulty: 'expert' }, { ...solo, difficulty: ['hard'] },
    { ...solo, difficulty: '__proto__' }, { ...solo, count: 40 },
    { ...solo, health: 800 }, { ...solo, bots: [{ team: 0 }] },
  ]) assert.equal(hub.receive('x', data), false);
  assert.equal(hub.rooms.size, 0);
  const r = room({});
  send({ type: 'joinRoom', code: r.code, name: 'Guest' }, 'guest');
  for (const value of ['advanced', true, null, 5, {}, ['hard']]) {
    assert.equal(send({ type: 'option', key: 'defendBots', value }).type, 'roomError');
  }
  assert.equal(send({ type: 'option', key: 'attackBots', value: 'easy' }, 'guest').type, 'roomError');
  assert.equal(r.settings.attackBots, 'off');
  assert.equal(r.settings.defendBots, 'off');
  assert.equal(hub.receive('x', { type: 'botInput', id: 1 }), false);
});

test('per-team fill uses only open slots at launch and preserves human assignments', () => {
  const { room, send } = setup();
  const r = room({ attackers: 2, defenders: 3, attackBots: 'easy', defendBots: 'hard' });
  send({ type: 'joinRoom', name: 'Guest', code: r.code }, 'guest');
  assert.equal(send(start).bots, 3);
  assert.equal(r.world.sessions.get('guest').team, 1);
  const ai = bots(r.world);
  assert.deepEqual(ai.map(p => p.team), [0, 1, 1]);
  assert.deepEqual(ai.map(p => p.bot.level), [config.levels.easy, config.levels.hard, config.levels.hard]);
});

test('bots buy one affordable loadout per round using the shared economy', () => {
  for (const money of [0, 1800]) {
    const { room, send, advance } = setup();
    const r = room({ startingMoney: money, defendBots: 'medium', defenders: 1 });
    assert.equal(send(start).bots, 1);
    const [s] = bots(r.world);
    advance(5);
    assert.equal(s.money + s.paid, money);
    assert.equal(s.loadout.price, s.paid);
    assert.equal(s.loadout.weapon, money ? RIFLE_ID : PISTOL_ID);
    if (money) assert.ok(s.loadout.cost > 0);
    assert.equal(s.received, 0);
    assert.equal(r.world.sessions.get('host').money, money);
  }
});

test('the graph reaches every site and patrol point, and walk paths avoid walls and window sills', () => {
  const nav = navigation(map);
  assert.equal(navigation(map), nav);
  const points = map.botRoutes.flatMap(routes => Object.values(routes).flat().map(point));
  for (const from of [...map.spawns, ...map.botExits.map(point), ...points, ...nav.nodes]) {
    for (const to of map.sites) {
      const path = nav.route(from, to);
      assert.equal(path.at(-1), to);
      let prev = from;
      for (const waypoint of path) {
        assert.ok(nav.clear(prev, waypoint));
        prev = waypoint;
      }
    }
  }
  assert.equal(nav.clear({ x: -10, z: -2 }, { x: -6, z: -2 }), false);
  assert.equal(nav.clear({ x: -10, z: 1.7 }, { x: -6, z: 1.7 }), true);
  assert.ok(nav.cover({ x: 0, z: 0 }, [0, 1.64, 15]));
});

test('bots clear their own spawn lanes before turning across a stationary teammate', () => {
  const { hub, send, advance } = setup();
  send(solo);
  const world = hub.membership.get('host').world;
  const human = world.sessions.get('host');
  advance(mode.buySeconds * TICK_RATE);
  for (let i = 0; i < TICK_RATE * 2; i++) {
    hub.step();
    for (const s of bots(world)) assert.ok(distance(s.player, human.player) > 1.5);
  }
});

test('vision rejects enemies behind the bot or a wall, but sees an exposed head through a window', () => {
  const { hub } = setup();
  const world = hub.quick.world;
  const a = { player: createPlayer({ x: -6, z: -2, yaw: Math.PI / 2, pitch: 0 }) };
  const b = { player: createPlayer({ x: -11, z: -2, yaw: 0, pitch: 0 }) };
  assert.ok(sight(a, b, world));
  a.player.yaw *= -1;
  assert.equal(sight(a, b, world), undefined);
  a.player.yaw *= -1;
  a.player.z = b.player.z = 0;
  assert.equal(sight(a, b, world), undefined);
});

test('all three difficulties wait out their reaction time, use validated input and reload normally', () => {
  const delays = [];
  for (const level of ['easy', 'medium', 'hard']) {
    const { room, send, advance } = setup();
    const r = room({ defenders: 1, defendBots: level, buyPhase: false });
    send(start);
    const [s] = bots(r.world);
    advance(1);
    Object.assign(s.player, { x: 0, z: 10, yaw: Math.PI, pitch: 0 });
    s.bot.elapsed = Math.ceil(config.spawnRunSeconds * TICK_RATE);
    const full = s.gun.ammo;
    const delay = Math.ceil(config.levels[level].reactionSeconds * TICK_RATE);
    advance(delay);
    assert.equal(s.gun.ammo, full);
    advance(1);
    assert.equal(s.gun.ammo, full - 1);
    assert.equal(s.ack, s.received);
    assert.equal(s.ack, delay + 2);
    delays.push(delay);
    s.gun.ammo = 0;
    advance(1);
    assert.ok(s.gun.reloadLeft > 0);
  }
  assert.ok(delays[0] > delays[1] && delays[1] > delays[2]);
  assert.ok(config.levels.easy.errorDegrees > config.levels.medium.errorDegrees);
  assert.ok(config.levels.medium.errorDegrees > config.levels.hard.errorDegrees);
  assert.ok(config.levels.hard.aggression > config.levels.medium.aggression);
  assert.ok(config.levels.medium.aggression > config.levels.easy.aggression);
});

test('attack bots navigate to a site and complete the timed action with ordinary inputs', () => {
  const { room, send, hub } = setup();
  const r = room({ attackers: 2, attackBots: 'medium', buyPhase: false });
  send({ type: 'assign', id: 1, team: 1, swap: null });
  send(start);
  const world = r.world;
  const human = world.sessions.get('host');
  Object.assign(human.player, { x: 19, z: -19 });
  const ai = bots(world);
  const actions = [0, 0];
  for (let i = 0; i < 25 * TICK_RATE && world.rounds.phase === 'live'; i++) {
    const before = ai.map(s => ({ ...s.player }));
    hub.step();
    ai.forEach((s, j) => {
      assert.ok(distance(before[j], s.player) <= 6.61 / TICK_RATE);
      if (s.keys === KEY.use) actions[j]++;
    });
  }
  assert.equal(world.rounds.phase, 'planted');
  assert.equal(world.rounds.bomb.site, 'A');
  assert.ok(Math.max(...actions) >= mode.plantSeconds * TICK_RATE);
  assert.equal(ai.filter(s => s.reward === mode.rewards.plant).length, 1);
});

test('a defender rotates across the map and defuses a plant beside a wall after the attacker dies', () => {
  const { room, send, hub } = setup();
  const r = room({ defenders: 1, defendBots: 'hard', buyPhase: false, roundTarget: 1 });
  send(start);
  const world = r.world;
  const round = world.rounds;
  const [s] = bots(world);
  world.sessions.get('host').health = 0;
  round.phase = 'planted';
  round.left = mode.bombSeconds * TICK_RATE;
  round.bomb = { site: 'B', x: 12.27, z: 2.4 };
  let using = 0;
  for (let i = 0; i < mode.bombSeconds * TICK_RATE && round.phase === 'planted'; i++) {
    if (s.useTicks) assert.ok(interaction(round, { ...s.player, team: s.team }, map, mode));
    hub.step();
    if (s.keys === KEY.use) using++;
  }
  assert.equal(round.result.reason, 'Bomb defused');
  assert.equal(using, mode.defuseSeconds * TICK_RATE);
  assert.equal(round.result.winner, 1);
});

test('solo results return to setup and discard all AI sessions', () => {
  const { hub, send, packets, advance } = setup();
  send(solo);
  const w = hub.membership.get('host').world;
  w.rounds.phase = 'match';
  w.rounds.left = 1;
  advance(1);
  assert.equal(packets.get('host').type, 'soloEnd');
  assert.equal(hub.rooms.size, 0);
  assert.equal(hub.membership.size, 0);
  assert.equal(send(solo).bots, 9);
});
