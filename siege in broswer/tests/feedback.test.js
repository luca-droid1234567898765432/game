import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameWorld } from '../server/world.js';
import { Rooms } from '../server/rooms.js';
import { KEY, RIFLE_ID, TICK_RATE } from '../shared/network.js';
import { resolveLoadout } from '../shared/weapon.js';
import { spatial, synthesize } from '../client/audio.js';
import map from '../data/maps/foundry.json' with { type: 'json' };
import mode from '../data/mode.json' with { type: 'json' };

const level = {
  ...map, boxes: [],
  spawns: [
    { x: -12, z: 1, pitch: -0.17, yaw: 0 },
    { x: -12, z: -1, pitch: -0.17, yaw: Math.PI },
    ...map.spawns.slice(2),
  ],
};
const join = { type: 'join', slots: resolveLoadout(RIFLE_ID).slots };
const rule = { ...mode, buySeconds: 0, resultSeconds: 2 / TICK_RATE, matchResultSeconds: 2 / TICK_RATE };
function setup(options = {}, boxes = []) {
  const world = new GameWorld({ ...level, boxes }, { ...rule, ...options });
  world.receive('one', join);
  world.receive('two', join);
  world.step();
  const [a, b] = world.sessions.values();
  const input = (s, keys) => ({ type: 'input', seq: s.received + 1, keys, stance: 'stand',
    lean: 0, yaw: s.player.yaw, pitch: s.player.pitch });
  function hold(count, peer = 'one', keys = KEY.fire) {
    for (let i = 0; i < count; i++) {
      assert.ok(world.receive(peer, input(world.sessions.get(peer), keys)));
      world.step();
    }
  }
  function tick(n) { for (let i = 0; i < n; i++) world.step(); }
  return { world, a, b, hold, input, tick };
}

test('damage has one private receipt and a kill generates exactly one public entry', () => {
  const { world, a, b, hold } = setup();
  hold(1);
  const frame = world.snapshot();
  const first = world.frameFor(a, frame);
  assert.ok(first.hit && !first.hit.lethal && !first.hit.friendly);
  assert.equal(world.frameFor(b, frame).hit, null);
  assert.ok(!('hit' in frame));
  assert.deepEqual(first.feed, []);
  assert.deepEqual(first.shots, [{ source: a.id, weapon: RIFLE_ID, volume: 1 }]);
  assert.deepEqual(world.snapshot().shots, []);
  hold(12);
  const end = world.snapshot();
  assert.equal(world.frameFor(a, end).hit.lethal, true);
  assert.equal(end.feed.length, 1);
  const [kill] = end.feed;
  assert.equal(kill.killer.id, a.id);
  assert.equal(kill.victim.id, b.id);
  assert.equal(kill.weapon, RIFLE_ID);
  assert.deepEqual(end.board.map(p => [p.kills, p.deaths]), [[1, 0], [0, 1]]);
  assert.ok(end.board.every(p => !('health' in p || 'x' in p || 'money' in p || 'gun' in p)));
  assert.deepEqual(world.snapshot().feed, end.feed);
});

test('the scoreboard survives a side swap, clears hit receipts and resets after victory', () => {
  const { world, a, hold, tick } = setup({ roundTarget: 2, swapAfter: 1 });
  hold(13);
  tick(2);
  assert.equal(world.rounds.attackTeam, 1);
  assert.equal(world.board()[0].kills, 1);
  assert.equal(world.personal(a).hit, null);
  assert.deepEqual(world.snapshot().feed, []);
  hold(13);
  assert.equal(world.rounds.phase, 'match');
  assert.equal(world.board()[0].kills, 2);
  tick(2);
  assert.deepEqual(world.board().map(p => [p.kills, p.deaths, p.objectives]), [[0, 0, 0], [0, 0, 0]]);
});

test('completed objective actions count once while interrupted input earns nothing', () => {
  const { world, hold } = setup({ plantSeconds: 3 / TICK_RATE, defuseSeconds: 2 / TICK_RATE });
  hold(2, 'one', KEY.use);
  hold(1, 'one', 0);
  assert.equal(world.board()[0].objectives, 0);
  hold(3, 'one', KEY.use);
  hold(2, 'two', KEY.use);
  assert.deepEqual(world.board().map(p => p.objectives), [1, 1]);
  assert.equal(world.rounds.result.reason, 'Bomb defused');
});

test('a wall or protected teammate gives no hit receipt and hidden shots stay out of spectator audio', () => {
  const wall = { min: [-15, 0, -0.1], max: [-10, 4, 0.1] };
  const { world, a, b, hold } = setup({}, [wall]);
  world.receive('observer', join);
  const spectator = world.sessions.get('observer');
  hold(1, 'two');
  const frame = world.snapshot();
  assert.equal(world.frameFor(b, frame).shots.length, 1);
  const view = world.frameFor(spectator, frame);
  assert.deepEqual(view.shots, []);
  assert.equal(view.board.length, 3);
  assert.ok(!view.players.some(p => p.id === b.id));
  assert.equal(world.personal(b).hit, null);
  assert.equal(a.health, mode.startingHealth);
  const blocked = setup();
  blocked.b.team = blocked.a.team;
  blocked.hold(1);
  assert.equal(blocked.world.personal(blocked.a).hit, null);
});

test('friendly eliminations register a death without awarding a kill', () => {
  const { world, a, b, hold } = setup({ friendlyFire: true });
  b.team = a.team;
  // Keep an opponent alive while testing a friendly elimination.
  world.receive('three', join);
  const other = world.sessions.get('three');
  other.health = 100;
  other.player.x = 8;
  hold(13);
  assert.equal(world.personal(a).hit.friendly, true);
  assert.equal(world.board()[0].kills, 0);
  assert.equal(world.board()[1].deaths, 1);
});

test('input cannot claim hit markers, scores, identities or sounds', () => {
  const { world, a, input } = setup();
  for (const field of ['hit', 'sound', 'shots', 'board', 'kills', 'feed', 'objectives', 'name']) {
    assert.equal(world.receive('one', { ...input(a, 0), [field]: 1 }), false);
    assert.equal(world.receive('one', { type: field }), false);
  }
  assert.equal(a.received, 0);
});

test('the room publishes server-approved names and includes bots in match totals', () => {
  const hub = new Rooms(map, () => {});
  hub.receive('p', { type: 'createRoom', name: 'Cass' });
  hub.receive('p', { type: 'option', key: 'defendBots', value: 'easy' });
  hub.receive('p', { type: 'start' });
  const rows = hub.membership.get('p').world.board();
  assert.equal(rows[0].name, 'Cass');
  assert.equal(rows.filter(p => p.bot && p.name.startsWith('Bot ')).length, 5);
});

test('generated audio contains finite, non-silent samples with distance attenuation and stereo direction', () => {
  const clips = synthesize(44100);
  for (const name of ['rifle', 'pistol', 'step', 'reload', 'ready', 'hit', 'out', 'hurt',
    'tick', 'plant', 'live', 'win', 'loss', 'blast']) {
    assert.ok(clips[name].every(Number.isFinite));
    assert.ok(clips[name].some(x => Math.abs(x) > 0.01));
    assert.ok(Math.abs(clips[name].at(-1)) < 0.001);
  }
  const listener = { x: 0, z: 0, yaw: 0 };
  const sound = spatial(listener, { x: 5, z: 0 }, 10);
  assert.equal(sound.volume, 0.25);
  assert.equal(sound.pan, 1);
  assert.equal(spatial(listener, { x: -5, z: 0 }, 10).pan, -1);
  assert.equal(spatial(listener, { x: 11, z: 0 }, 10).volume, 0);
});
