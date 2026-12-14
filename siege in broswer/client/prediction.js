import { simulateInput, simulateWeapon, wrapAngle } from '../shared/network.js';

// Reproduce recoil and the ammo display without sampling local shot spread.
export function predictWeapon(gun, stats, input) {
  simulateWeapon(gun, stats, input, input.keys, () => 0);
}

// Start with the last server result, then replay only unacknowledged inputs.
// Keep any look or toggle made since the last prediction tick.
export function reconcile(player, self, pending, obstacles, speedScale) {
  const { yaw, pitch, stance, leanTarget } = player;
  while (pending.length && pending[0].seq <= self.ack) pending.shift();
  Object.assign(player, self);
  for (const input of pending) simulateInput(player, input, obstacles, speedScale);
  Object.assign(player, { yaw, pitch, stance, leanTarget });
}

// Blend continuous properties only. A short path across ±π avoids full spins.
export function interpolate(a, b, t) {
  const result = { ...b };
  for (const key of ['x', 'y', 'z', 'pitch', 'height', 'lean', 'kickYaw', 'kickPitch', 'zoom']) {
    if (!(key in a) || !(key in b)) continue;
    result[key] = a[key] + (b[key] - a[key]) * t;
  }
  result.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * t;
  return result;
}

export function sampleSnapshots(frames, target, localId) {
  if (!frames.length) return [];
  while (frames.length > 2 && frames[1].tick <= target) frames.shift();
  const a = frames[0], b = frames[1] ?? a;
  const fraction = Math.max(0, Math.min(1, (target - a.tick) / (b.tick - a.tick || 1)));
  const others = [];
  for (const next of b.players) {
    if (next.id === localId || next.alive === false) continue;
    const prev = a.players.find(p => p.id === next.id);
    others.push(prev ? interpolate(prev, next, fraction) : next);
  }
  return others;
}
