import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachments, createWeapon, resolveLoadout, stepWeapon, viewAngles, weapons } from '../shared/weapon.js';
import { createPlayer, move, stances } from '../shared/movement.js';

const stock = weapons.vx7;
const player = createPlayer({ x: 0, z: 0, yaw: 0, pitch: 0 });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b);
const fire = { fire: true };
const zero = () => 0;

test('each slot accepts only one known ID and invalid saved values cannot supply stats', () => {
  const result = resolveLoadout('vx7', {
    damage: 500, ammo: 999, sight: ['prism', 'iris'], grip: 'nova',
    barrel: '__proto__', suppressor: 'constructor', scale: { rpm: 20000 },
  });
  assert.equal(result.cost, 0);
  assert.deepEqual(result.stats, stock);
  assert.ok(Object.values(result.slots).every(value => value === null));
  assert.throws(() => resolveLoadout('unknown'));
});

test('individual choices and a full loadout derive from JSON, with costs counted once', () => {
  const originals = structuredClone(stock);
  for (const [slot, choices] of Object.entries(attachments)) {
    assert.ok(Object.keys(choices).length >= 2);
    for (const [id, item] of Object.entries(choices)) {
      const { stats, cost, slots } = resolveLoadout('vx7', { [slot]: id });
      assert.equal(slots[slot], id);
      assert.equal(cost, item.cost);
      assert.notDeepEqual(stats, stock);
    }
  }
  const preset = { sight: 'iris', barrel: 'arc', grip: 'orbit', suppressor: 'veil' };
  const { stats, cost } = resolveLoadout('vx7', preset);
  close(stats.zoom, 2);
  close(stats.recoilScale, 0.92 * 0.9);
  close(stats.flashScale, 0.25);
  close(stats.soundScale, 0.8);
  close(cost, 1250);
  assert.deepEqual(stock, originals);
  const p = createPlayer({ x: 0, z: 0, yaw: 0 });
  move(p, { forward: 1 }, 1, [], stats.speedScale);
  close(-p.z, stances.stand.speed * stats.speedScale);
});

test('holding fire is rate limited at different frame rates and stops at zero', () => {
  for (const fps of [15, 30, 60, 144]) {
    const gun = createWeapon(stock);
    let shots = 0;
    for (let i = 0; i < fps; i++) {
      shots += stepWeapon(gun, stock, player, fire, 1 / fps).length;
    }
    assert.equal(shots, stock.rpm / 60);
    assert.equal(gun.ammo, stock.magazine - shots);
    assert.equal(stepWeapon(gun, stock, player, fire, 5).length, stock.magazine - shots);
    assert.equal(gun.ammo, 0);
    assert.equal(stepWeapon(gun, stock, player, fire, 1).length, 0);
    assert.equal(gun.reserve, stock.reserve);
  }
});

test('first shot precedes kick, subsequent shots follow it, and recovery resets the pattern', () => {
  const gun = createWeapon(stock);
  const [first, second] = stepWeapon(gun, stock, player, fire, 0.11, zero);
  close(first[0], 0);
  close(first[1], 0);
  close(first[2], -1);
  assert.ok(second[1] > 0);
  assert.equal(gun.pattern, 2);
  const pitch = viewAngles(player, gun).pitch;
  stepWeapon(gun, stock, player, {}, stock.patternResetSeconds);
  assert.equal(gun.pattern, 0);
  assert.ok(viewAngles(player, gun).pitch < pitch);
  const modified = createWeapon(stock);
  const { stats } = resolveLoadout('vx7', { grip: 'orbit' });
  stepWeapon(modified, stats, player, fire, 0.11, zero);
  close(viewAngles(player, modified).pitch, pitch * stats.recoilScale);
});

test('aiming tightens spread, and a slower sight takes longer to center', () => {
  const gun = createWeapon(stock);
  const { stats } = resolveLoadout('vx7', { sight: 'iris' });
  stepWeapon(gun, stats, player, { aim: true }, stock.aimSeconds);
  assert.ok(gun.aim > 0 && gun.aim < 1);
  stepWeapon(gun, stats, player, { aim: true }, 0.1);
  const [focused] = stepWeapon(gun, stats, player, { ...fire, aim: true }, 0.01, () => 0.5);
  const [normal] = stepWeapon(createWeapon(stock), stock, player, fire, 0.01, () => 0.5);
  close(Math.hypot(...focused), 1);
  close(Math.asin(focused[0]) / Math.asin(normal[0]), stock.aimSpreadScale);
});

test('reload locks firing, ignores repeats, and fills only the missing rounds', () => {
  const gun = createWeapon(stock);
  stepWeapon(gun, stock, player, { reload: true }, 0.1);
  assert.equal(gun.reloadLeft, 0);
  stepWeapon(gun, stock, player, fire, 1.2);
  assert.equal(gun.ammo, 18);
  assert.deepEqual(stepWeapon(gun, stock, player, { reload: true, fire: true }, 1), []);
  assert.deepEqual(stepWeapon(gun, stock, player, { reload: true, fire: true }, 1), []);
  assert.equal(gun.ammo, 18);
  assert.equal(gun.reserve, 90);
  close(gun.reloadLeft, 0.1);
  stepWeapon(gun, stock, player, {}, 0.1);
  assert.equal(gun.ammo, 30);
  assert.equal(gun.reserve, 78);
  assert.equal(gun.reloadLeft, 0);
});

test('a short last reload exhausts the reserve and cannot manufacture ammunition', () => {
  const gun = createWeapon(stock);
  gun.ammo = 0;
  gun.reserve = 3;
  stepWeapon(gun, stock, player, { reload: true }, stock.reloadSeconds);
  assert.equal(gun.ammo, 3);
  assert.equal(gun.reserve, 0);
  assert.equal(stepWeapon(gun, stock, player, fire, 1).length, 3);
  stepWeapon(gun, stock, player, { reload: true }, 0.5);
  assert.equal(gun.reloadLeft, 0);
  assert.equal(gun.ammo, 0);
});
