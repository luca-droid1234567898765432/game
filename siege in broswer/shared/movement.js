import movement from '../data/movement.json' with { type: 'json' };

export const { stances, halfWidth, headHalfSize } = movement;

export function createPlayer(spawn) {
  return {
    y: 0, fallSpeed: 0,
    ...spawn,
    stance: 'stand',
    height: stances.stand.height,
    leanTarget: 0,
    lean: 0,
    sprinting: false,
  };
}

// Slabs and treads stop sight lines. Their walking surfaces are handled by
// the continuous height function below, so the camera never bumps on a step.
export function movementObstacles(boxes, map = {}) {
  const walls = boxes.filter(({ kind, min, max }) => !['tread','slab','roof','hatch'].includes(kind) &&
    min[1] < (map.rise ?? 0) + stances.stand.height && max[1] > 0)
    .map(({ min, max }) => ({
      x0: min[0] - halfWidth,
      x1: max[0] + halfWidth,
      z0: min[2] - halfWidth,
      z1: max[2] + halfWidth,
      bottom: min[1],
      top: max[1],
    }));
  walls.ramps = map.ramps;
  walls.hatches = map.hatches;
  walls.open = 0;
  return walls;
}

export function toggleStance(player, stance, obstacles) {
  const next = player.stance === stance ? 'stand' : stance;
  // Reject a rise under cover. Don't queue a surprise stand-up on exit.
  const y = player.y ?? 0;
  if (obstacles.some(b => b.top > y && b.bottom < y + stances[next].height &&
    player.x > b.x0 && player.x < b.x1 && player.z > b.z0 && player.z < b.z1)) return;
  player.stance = next;
}

export function toggleLean(player, direction) {
  player.leanTarget = player.leanTarget === direction ? 0 : direction;
}

function slide(player, dx, dz, height, obstacles) {
  const y = player.y ?? 0;
  let x = player.x + dx;
  let z = player.z + dz;
  for (const b of obstacles) {
    if (y >= b.top || y + height <= b.bottom || player.z <= b.z0 || player.z >= b.z1) continue;
    if (player.x <= b.x0) x = Math.min(x, b.x0);
    if (player.x >= b.x1) x = Math.max(x, b.x1);
  }

  // Resolve Z against the updated X so unblocked motion continues along walls.
  for (const b of obstacles) {
    if (y >= b.top || y + height <= b.bottom || x <= b.x0 || x >= b.x1) continue;
    if (player.z <= b.z0) z = Math.min(z, b.z0);
    if (player.z >= b.z1) z = Math.max(z, b.z1);
  }
  player.x = x;
  player.z = z;
  if (!obstacles.ramps) return;
  for (const ramp of obstacles.ramps) {
    if (z <= ramp.z0 || z >= ramp.z1) continue;
    const t = (x - ramp.low) / (ramp.high - ramp.low);
    if (t >= 0 && t <= 1) {
      player.y = t * ramp.rise;
      return;
    }
  }
  const rise = obstacles.ramps[0].rise;
  player.y = y > rise / 2 ? rise : 0;
}

// A player drops only through the clear opening, never through its rim.
// Keep the body inside the shaft until the player lands on the lower floor.
function drop(player, obstacles, dt) {
  if (!player.y || !obstacles.open) return false;
  if (!player.fallSpeed && !obstacles.hatches.some(([a,b,c,d], i) =>
    (obstacles.open & (1 << i)) && player.x >= a + halfWidth && player.x <= c - halfWidth &&
    player.z >= b + halfWidth && player.z <= d - halfWidth)) return false;
  player.fallSpeed += 16 * dt;
  player.y = Math.max(0, player.y - player.fallSpeed * dt);
  if (player.y === 0) player.fallSpeed = 0;
  return true;
}

function approach(value, target, amount) {
  return value < target ? Math.min(value + amount, target) : Math.max(value - amount, target);
}

// Interpolate by actual height so reversing a stance change never snaps the view.
function atHeight(height, property) {
  const { prone, crouch, stand } = stances;
  const low = height < crouch.height ? prone : crouch;
  const high = height < crouch.height ? crouch : stand;
  const t = (height - low.height) / (high.height - low.height);
  return low[property] + (high[property] - low[property]) * t;
}

// Yaw 0 faces -Z. Pitch and camera roll never change the direction of walking.
export function move(player, { forward = 0, right = 0, sprint = false }, seconds, obstacles, speedScale = 1) {
  const length = Math.hypot(forward, right);
  const steps = Math.max(1, Math.ceil(seconds * 120));
  const dt = seconds / steps;
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  const target = stances[player.stance];
  for (let i = 0; i < steps; i++) {
    player.height = approach(player.height, target.height, movement.heightChangePerSecond * dt);
    player.lean = approach(player.lean, player.leanTarget, dt / movement.leanSeconds);
    player.sprinting = sprint && forward > 0 && player.height === stances.stand.height &&
      player.stance === 'stand' && player.lean === 0 && player.leanTarget === 0;
    if (drop(player, obstacles, dt) || !length) continue;
    const speed = player.sprinting ? movement.sprintSpeed : atHeight(player.height, 'speed');
    const scale = speed * speedScale * dt / length;
    const dx = (right * cos - forward * sin) * scale;
    const dz = (-forward * cos - right * sin) * scale;
    // Reserve headroom as soon as we start rising, even while walking.
    slide(player, dx, dz, Math.max(player.height, target.height), obstacles);
  }
}

// Sweep the head from the body center toward the requested lean. Each expanded
// wall clips the offset at its first intersection, including at diagonal corners.
function leanClearance(player, dx, dz, obstacles) {
  const top = (player.y ?? 0) + player.height;
  const inset = halfWidth - headHalfSize;
  let fraction = 1;
  for (const b of obstacles) {
    if (b.top <= top - 2 * headHalfSize || b.bottom >= top) continue;
    let near = 0;
    let far = fraction;
    for (const [origin, delta, min, max] of [
      [player.x, dx, b.x0 + inset, b.x1 - inset],
      [player.z, dz, b.z0 + inset, b.z1 - inset],
    ]) {
      if (Math.abs(delta) < 1e-10) {
        if (origin <= min || origin >= max) far = 0;
        continue;
      }
      const t0 = (min - origin) / delta;
      const t1 = (max - origin) / delta;
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
    }
    if (near < far) fraction = near;
  }
  return fraction;
}

// The camera is always at the center of the same head box used for collision.
export function pose(player, obstacles) {
  const { x, z, yaw, height, lean } = player;
  const distance = lean * atHeight(height, 'leanDistance');
  const dx = Math.cos(yaw) * distance;
  const dz = -Math.sin(yaw) * distance;
  const fraction = lean ? leanClearance(player, dx, dz, obstacles) : 1;
  const eyeX = x + dx * fraction;
  const eyeZ = z + dz * fraction;
  const y = player.y ?? 0;
  const neck = y + height - 2 * headHalfSize;
  return {
    eye: [eyeX, y + height - headHalfSize, eyeZ],
    roll: -lean * fraction * atHeight(height, 'leanDegrees') * Math.PI / 180,
    body: {
      min: [x - halfWidth, y, z - halfWidth],
      max: [x + halfWidth, neck, z + halfWidth],
    },
    head: {
      min: [eyeX - headHalfSize, neck, eyeZ - headHalfSize],
      max: [eyeX + headHalfSize, y + height, eyeZ + headHalfSize],
    },
  };
}
