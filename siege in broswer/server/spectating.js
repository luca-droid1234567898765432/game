import { pose } from '../shared/movement.js';
import { traceMap } from '../shared/hitscan.js';
import { viewAngles } from '../shared/weapon.js';

// The server selects a living ally by ID. A client can only request a step
// through the list and cannot supply a camera position or target identity.
export function watch(s, players, step = 0) {
  if (s.health) return;
  const allies = players.filter(p => p.team === s.team && p.health);
  const index = Math.max(0, allies.findIndex(p => p.id === s.watching));
  const target = allies[(index + step + allies.length) % allies.length];
  s.watching = target?.id;
  return target;
}

function visible(camera, target, world) {
  const { eye, roll } = pose(camera.player, world.obstacles);
  const { yaw, pitch } = viewAngles(camera.player, camera.gun);
  const zoom = 1 + (camera.loadout.stats.zoom - 1) * camera.gun.aim;
  const half = Math.tan(65 * Math.PI / 360) / zoom;
  const { head, body } = pose(target, world.obstacles);
  // Use a fixed 16:9 view for filtering. Never accept client field-of-view
  // or screen size claims. Check the head and torso, including their edges.
  for (const { min, max } of [head, body]) {
    for (const x of [(min[0] + max[0]) / 2, min[0], max[0]]) {
      for (const z of [(min[2] + max[2]) / 2, min[2], max[2]]) {
        for (const y of [(min[1] + max[1]) / 2, max[1] - 0.02, min[1] + 0.02]) {
          const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2];
          const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
          const forward = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
          const up = dy * Math.cos(pitch) - forward * Math.sin(pitch);
          const depth = forward * Math.cos(pitch) + dy * Math.sin(pitch);
          if (depth <= 0 || Math.abs(right * Math.cos(roll) + up * Math.sin(roll)) > depth * half * 16 / 9 ||
            Math.abs(up * Math.cos(roll) - right * Math.sin(roll)) > depth * half) continue;
          const length = Math.hypot(dx, dy, dz);
          if (!traceMap(eye, [dx / length, dy / length, dz / length], world.boxes, length)) return true;
        }
      }
    }
  }
  return false;
}

export function spectatorFrame(world, session, frame) {
  const camera = watch(session, [...world.sessions.values()]);
  const players = frame.players.filter(p => p.team === session.team ||
    (camera && p.alive && visible(camera, p, world)));
  const allowed = new Set(players.map(p => p.id));
  const impacts = frame.impacts.filter(mark => allowed.has(mark.source));
  const shots = frame.shots.filter(shot => allowed.has(shot.source));
  return { ...frame, players, impacts, shots, watching: camera?.id ?? null };
}
