import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rooms } from '../server/rooms.js';
import { KEY, TICK_RATE, RIFLE_ID, PISTOL_ID } from '../shared/network.js';
import { resolveLoadout } from '../shared/weapon.js';
import { validCode } from '../shared/lobby.js';
import map from '../data/maps/foundry.json' with { type: 'json' };
import mode from '../data/mode.json' with { type: 'json' };

const start = { type: 'start' };
const join = { type: 'join', slots: resolveLoadout(RIFLE_ID).slots };
const option = (key, value) => ({ type: 'option', key, value });
const assign = (id, team, swap = null) => ({ type: 'assign', id, team, swap });

function setup() {
  const last = new Map();
  const hub = new Rooms(map, (peer, packet) => last.set(peer, structuredClone(packet)));
  function send(peer, data) {
    assert.ok(hub.receive(peer, data));
    return last.get(peer);
  }
  function create(name) {
    return send(name, { type: 'createRoom', name }).code;
  }
  function enter(name, code) {
    return send(name, { type: 'joinRoom', name, code });
  }
  const code = create('Alex');
  return { hub, last, send, create, enter, code, room: hub.rooms.get(code) };
}

test('codes, members and world snapshots stay separate across rooms and quick play', () => {
  const { hub, last, send, create, enter, code, room } = setup();
  const other = create('Brynn');
  assert.ok(validCode(code) && validCode(other));
  assert.notEqual(code, other);
  enter('Cam', code);
  enter('Dee', other);
  assert.equal(last.get('Alex').players.length, 2);
  assert.deepEqual(last.get('Brynn').players.map(p => p.name), ['Brynn', 'Dee']);
  send('Evan', join);
  send('Alex', start);
  assert.equal(last.get('Cam').launch, true);
  assert.equal(last.get('Dee').type, 'lobby');
  send('Brynn', option('startingMoney', 3200));
  send('Brynn', start);
  hub.step();
  hub.step();
  assert.equal(last.get('Cam').money, mode.startingMoney);
  assert.equal(last.get('Dee').money, 3200);
  assert.equal(last.get('Evan').count, 1);
  assert.equal(last.get('Evan').round.phase, 'warmup');
  assert.equal(hub.receive('Alex', { type: 'joinRoom', name: 'Alex', code: other }), false);
  assert.equal(room.world.sessions.has('Dee'), false);
});

test('only the host can configure settings, assign teams and start, and settings are bounded', () => {
  const { hub, last, send, enter, code, room } = setup();
  assert.equal(send('Alex', start).type, 'roomError');
  enter('Bea', code);
  for (const data of [option('friendlyFire', true), assign(2, 0), start]) {
    assert.equal(send('Bea', data).type, 'roomError');
  }
  assert.equal(last.get('Alex').settings.friendlyFire, false);
  assert.equal(room.world, null);
  const before = structuredClone(room.settings);
  for (const [key, value] of [
    ['attackers', 0], ['defenders', 6], ['attackers', 1.5], ['buyPhase', 1],
    ['roundSeconds', -1], ['roundSeconds', 301], ['roundSeconds', '60'],
    ['roundTarget', 14], ['startingMoney', 9001], ['startingMoney', -1],
    ['friendlyFire', 'on'], ['maxMoney', 100], ['__proto__', {}], ['host', 2],
  ]) assert.equal(send('Alex', option(key, value)).type, 'roomError');
  assert.deepEqual(room.settings, before);
  assert.equal(hub.receive('Alex', { ...start, team: 1 }), false);
  assert.equal(hub.receive('intruder', start), false);
  assert.equal(hub.receive('intruder', { type: 'createRoom', name: '<script>' }), false);
  assert.equal(hub.receive('intruder', { type: 'joinRoom', name: '', code, host: true }), false);
  assert.equal(room.members.size, 2);
});

test('uneven 1v2 accepts a full-team swap, prevents overbooking and honors assignments on spawn', () => {
  const { send, enter, code, room } = setup();
  send('Alex', option('attackers', 1));
  send('Alex', option('defenders', 2));
  enter('Bea', code);
  enter('Cam', code);
  assert.equal(enter('Dee', code).type, 'roomError');
  assert.equal(send('Alex', option('defenders', 1)).type, 'roomError');
  assert.equal(send('Alex', assign(1, 1)).type, 'roomError');
  assert.equal(send('Alex', assign(1, 1, 42)).type, 'roomError');
  const moved = send('Alex', assign(1, 1, 3));
  assert.deepEqual(moved.players.map(p => p.team), [1, 1, 0]);
  send('Alex', start);
  const players = [...room.world.sessions.values()];
  assert.deepEqual(players.map(s => s.team), [1, 1, 0]);
  assert.deepEqual(players.map(s => Math.sign(s.player.z)), [-1, -1, 1]);
  assert.equal(new Set(players.map(s => s.spawn)).size, 3);
  assert.equal(enter('Evan', code).type, 'roomError');
});

test('assignments into open seats transfer a player, player counts control start eligibility', () => {
  const { send, enter, code, room } = setup();
  enter('Bea', code);
  send('Alex', assign(2, 0));
  assert.equal(send('Alex', start).type, 'roomError');
  assert.equal(room.world, null);
  send('Alex', assign(1, 1));
  send('Alex', start);
  assert.equal(room.world.sessions.get('Alex').team, 1);
});

test('host disconnection migrates ownership and the last departure releases the code', () => {
  const { hub, last, enter, code, send } = setup();
  enter('Bea', code);
  enter('Cam', code);
  hub.remove('Alex');
  assert.equal(last.get('Cam').host, last.get('Bea').self);
  send('Bea', option('friendlyFire', true));
  assert.equal(last.get('Cam').settings.friendlyFire, true);
  hub.remove('Bea');
  hub.remove('Cam');
  assert.equal(hub.rooms.size, 0);
  assert.equal(hub.membership.size, 0);
  assert.equal(enter('Guest', code).type, 'roomError');
  assert.equal(enter('Guest', 'INVALID').type, 'roomError');
});

test('no-buy settings set the actual server timer, weapon, match target and return to the same lobby', () => {
  const { hub, send, enter, code, room, last } = setup();
  enter('Bea', code);
  for (const [key, value] of Object.entries({
    roundTarget: 1, buyPhase: false, startingMoney: 0, roundSeconds: 30, friendlyFire: true,
  })) send('Alex', option(key, value));
  const launched = send('Alex', start);
  assert.equal(launched.round.phase, 'live');
  assert.equal(launched.round.seconds, 30);
  assert.equal(launched.round.target, 1);
  assert.equal(launched.money, 0);
  assert.equal(launched.self.weapon, RIFLE_ID);
  assert.equal(room.world.rounds.rules.friendlyFire, true);
  assert.equal(hub.receive('Alex', option('roundSeconds', 60)), false);
  send('Bea', { type: 'pause' });
  assert.equal(send('Bea', join).self.team, 1);
  for (let t = 0; t < 30 * TICK_RATE; t++) hub.step();
  assert.equal(last.get('Bea').round.phase, 'match');
  assert.equal(last.get('Bea').round.result.winner, 1);
  for (let t = 0; t < mode.matchResultSeconds * TICK_RATE; t++) hub.step();
  assert.equal(last.get('Bea').type, 'lobby');
  assert.equal(last.get('Bea').code, code);
  assert.equal(room.world, null);
  // A delayed pause from the previous match must not replace the room notice.
  assert.equal(send('Bea', { type: 'pause' }).notice, 'Match finished.');
  send('Alex', option('buyPhase', true));
  const next = send('Alex', start);
  assert.equal(next.self.weapon, PISTOL_ID);
  assert.equal(next.round.phase, 'buy');
  assert.deepEqual(next.round.scores, [0, 0]);
});

test('launch includes the current roster size before the first state frame', () => {
  const { hub, last, send, enter, code } = setup();
  enter('Bea', code);
  enter('Cam', code);
  assert.equal(send('Alex', start).count, 3);
  hub.remove('Bea');
  hub.step();
  assert.equal(last.get('Cam').type, 'lobby');
  send('Alex', assign(3, 1));
  assert.equal(send('Alex', start).count, 2);
  assert.equal(last.get('Cam').count, 2);
});

test('losing a team during the buy phase returns the remaining host to the room', () => {
  const { hub, last, send, enter, code } = setup();
  enter('Bea', code);
  send('Alex', start);
  hub.remove('Alex');
  hub.step();
  const left = last.get('Bea');
  assert.equal(left.type, 'lobby');
  assert.equal(left.host, left.self);
  assert.equal(left.players.length, 1);
});

test('friendly fire changes damage between teammates in the custom match only', () => {
  for (const enabled of [false, true]) {
    const { hub, send, enter, code, room } = setup();
    enter('Bea', code);
    enter('Cam', code);
    send('Alex', option('buyPhase', false));
    send('Alex', option('friendlyFire', enabled));
    send('Alex', start);
    const ally = room.world.sessions.get('Cam');
    const before = ally.health;
    send('Alex', {
      type: 'input', seq: 1, keys: KEY.fire, yaw: Math.PI / 2, pitch: -0.1,
      stance: 'stand', lean: 0,
    });
    hub.step();
    assert.equal(ally.health < before, enabled);
    assert.equal(hub.quick.world.rounds.rules.friendlyFire, mode.friendlyFire);
  }
});

test('a full 5v5 swaps sides after the first round in a first-to-two match', () => {
  const { hub, send, enter, code, room } = setup();
  for (let i = 1; i < 10; i++) enter('Guest' + i, code);
  assert.equal(enter('Extra', code).type, 'roomError');
  send('Alex', option('roundTarget', 2));
  send('Alex', option('roundSeconds', 30));
  send('Alex', option('buyPhase', false));
  send('Alex', start);
  const players = [...room.world.sessions.values()];
  const original = players.map(s => Math.sign(s.player.z));
  assert.equal(new Set(players.map(s => s.spawn)).size, 10);
  for (let i = 0; i < (30 + mode.resultSeconds) * TICK_RATE; i++) hub.step();
  assert.equal(room.world.rounds.number, 2);
  assert.deepEqual(room.world.rounds.scores, [0, 1]);
  assert.deepEqual(players.map(s => Math.sign(s.player.z)), original.map(sign => -sign));
  assert.equal(new Set(players.map(s => s.spawn)).size, 10);
});
