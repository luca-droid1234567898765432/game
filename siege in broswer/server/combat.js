import { traceBoxes, traceMap } from '../shared/hitscan.js';
import { pose } from '../shared/movement.js';

// Resolve a tick against a single set of poses. Both players can fire on
// the same tick, regardless of the order in which they joined the session.
export function resolveShots(shots, sessions, obstacles, boxes, impacts, rounds, confirm, surfaceHit) {
  const poses = new Map();
  for (const session of sessions) {
    if (session.health > 0) poses.set(session, pose(session.player, obstacles));
  }

  for (const { shooter, direction } of shots) {
    const { damage, range } = shooter.loadout.stats;
    const origin = poses.get(shooter).eye;
    const wall = traceMap(origin, direction, boxes, range);
    let distance = wall?.distance ?? range;
    let target;
    for (const [other, { body, head }] of poses) {
      if (other === shooter) continue;
      const hit = traceBoxes(origin, direction, [body, head], distance);
      if (hit && (hit.distance < distance || (!wall && !target))) {
        distance = hit.distance;
        target = other;
      }
    }

    if (target) {
      if (!target.health || (!rounds.rules.friendlyFire && shooter.team === target.team)) continue;
      target.health = Math.max(0, target.health - damage);
      confirm(shooter, target);
      if (!target.health) {
        rounds.kill(shooter, target);
        target.queue.length = 0;
        target.ack = target.received;
        target.player.sprinting = false;
      }
    } else if (wall) {
      surfaceHit?.(wall.point, damage);
      impacts.push({ hit: wall, origin, direction, source: shooter.id });
    }
  }
}
