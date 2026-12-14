import { traceBoxes, traceMap } from '../shared/hitscan.js';
import { movementObstacles } from '../shared/movement.js';

export const point = ([x, z, y = 0]) => ({ x, z, y });
export const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z, (b.y ?? 0) - (a.y ?? 0));

const graphs = new WeakMap();

// Build one visibility graph per map. Test walking paths with the standing
// player's footprint, so windows allow sight without becoming walkable edges.
export function navigation(map) {
  if (graphs.has(map)) return graphs.get(map);
  const walls = movementObstacles(map.boxes, map).map(b => ({
    min: [b.x0 - 0.10, b.bottom - 1.79, b.z0 - 0.10], max: [b.x1 + 0.10, b.top - 0.001, b.z1 + 0.10],
  }));
  // Avoid the void, hatch covers and stair footprints on level paths.
  // Only a direct edge between the two landings changes floors.
  if (map.ramps) {
    for (const [a,b,c,d] of [map.void, ...map.hatches]) {
      walls.push({ min: [a-0.42, 2, b-0.42], max: [c+0.42, 4, d+0.42] });
    }
    for (const { low, high, z0, z1 } of map.ramps) {
      walls.push({ min: [Math.min(low, high), -1, z0], max: [Math.max(low, high), 4, z1] });
    }
  }
  function onStair(p, ramp) {
    if (p.z < ramp.z0 + 0.45 || p.z > ramp.z1 - 0.45) return false;
    const x = ramp.low + (ramp.high - ramp.low) * p.y / ramp.rise;
    return Math.abs(p.x - x) <= 1.1;
  }
  function clear(a, b) {
    if ((a.y ?? 0) !== (b.y ?? 0)) {
      return Boolean(map.ramps?.some(r => onStair(a, r) && onStair(b, r)));
    }
    const d = distance(a, b);
    return !d || !traceBoxes([a.x, a.y ?? 0, a.z], [(b.x - a.x) / d, 0, (b.z - a.z) / d], walls, d);
  }
  const nodes = map.waypoints.map(point).filter(p => !walls.some(({ min, max }) =>
    p.y >= min[1] && p.y <= max[1] && p.x >= min[0] && p.x <= max[0] && p.z >= min[2] && p.z <= max[2]));

  // Shortest paths between static nodes are reused for every bot and round.
  const cost = nodes.map(a => nodes.map(b => clear(a, b) ? distance(a, b) : Infinity));
  const next = nodes.map(() => nodes.map((_, i) => i));
  for (let k = 0; k < nodes.length; k++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = 0; j < nodes.length; j++) {
        const via = cost[i][k] + cost[k][j];
        if (via < cost[i][j]) {
          cost[i][j] = via;
          next[i][j] = next[i][k];
        }
      }
    }
  }

  function route(from, to) {
    if (clear(from, to)) return [to];
    const end = nodes.map(p => clear(p, to) ? distance(p, to) : Infinity);
    let best = Infinity, first, last;
    for (const [i, p] of nodes.entries()) {
      if (!clear(from, p)) continue;
      const start = distance(from, p);
      for (let j = 0; j < nodes.length; j++) {
        const length = start + cost[i][j] + end[j];
        if (length < best) {
          best = length;
          first = i;
          last = j;
        }
      }
    }
    if (first === undefined) return [];
    const path = [nodes[first]];
    while (first !== last) {
      first = next[first][last];
      path.push(nodes[first]);
    }
    path.push(to);
    return path;
  }

  // Select a nearby, directly reachable spot behind solid cover.
  function cover(from, threat) {
    let nearest = 9, result;
    for (const p of nodes) {
      const d = distance(from, p);
      if (d < 0.6 || d >= nearest || !clear(from, p)) continue;
      const range = Math.hypot(p.x - threat[0], p.z - threat[2]);
      if (range && traceMap(threat, [(p.x - threat[0]) / range, 0, (p.z - threat[2]) / range], map.boxes, range)) {
        nearest = d;
        result = p;
      }
    }
    return result;
  }

  const graph = { route, clear, cover, nodes };
  graphs.set(map, graph);
  return graph;
}
