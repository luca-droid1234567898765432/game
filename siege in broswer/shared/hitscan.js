// Ray vs. the same solid boxes that define the map. Direction must be a unit
// vector. Return just the nearest surface, including the floor at Y = 0.
export function traceMap(origin, direction, boxes, range) {
  const floor = direction[1] < 0 ? -origin[1] / direction[1] : Infinity;
  const hit = traceBoxes(origin, direction, boxes, Math.min(range, floor));
  if (hit || floor > range) return hit;
  const point = origin.map((value, i) => value + direction[i] * floor);
  return { point, normal: [0, 1, 0], distance: floor };
}

// Character boxes have no implicit floor. Overlapping players can start
// inside a box because the game allows walking through other players.
export function traceBoxes(origin, direction, boxes, range) {
  let nearest = range;
  let normal = null;

  for (const { min, max, movementOnly } of boxes) {
    if (movementOnly) continue;
    let entry = -Infinity;
    let exit = nearest;
    let face = -1;
    for (let axis = 0; axis < 3; axis++) {
      const d = direction[axis];
      if (Math.abs(d) < 1e-10) {
        if (origin[axis] < min[axis] || origin[axis] > max[axis]) {
          exit = -Infinity;
          break;
        }
        continue;
      }
      const a = (min[axis] - origin[axis]) / d;
      const b = (max[axis] - origin[axis]) / d;
      if (Math.min(a, b) > entry) {
        entry = Math.min(a, b);
        face = axis;
      }
      exit = Math.min(exit, Math.max(a, b));
      if (exit < entry) break;
    }
    if (exit < 0 || entry > exit) continue;
    nearest = Math.max(0, entry);
    normal = [0, 0, 0];
    normal[face] = -Math.sign(direction[face]);
  }
  if (!normal) return null;
  const point = origin.map((value, i) => value + direction[i] * nearest);
  return { point, normal, distance: nearest };
}
