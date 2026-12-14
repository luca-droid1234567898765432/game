import plan from '../data/maps/bistro.json' with { type: 'json' };

// The plan uses east/south coordinates and z for elevation. Center it on the
// renderer's origin, keep one unit per metre and reserve world Y for height.
const { ground, upper } = plan.floors;
const rise = upper.z;
const middle = ([a, b, c, d]) => [(a + c) / 2, (b + d) / 2];
const footprint = [0, 0, 60, 44];
const [cx, cz] = middle(footprint);
const local = ([a, b, c, d]) => [a - cx, b - cz, c - cx, d - cz];
const node = ([x, z], y = 0) => [x - cx, z - cz, y];

// Cut rectangular openings out of solid walls or slabs. The result has no
// overlapping cells, even where an opening crosses a previous cut.
function subtract(rect, openings) {
  return openings.reduce((pieces, [l, n, r, s]) => pieces.flatMap(([a, b, c, d]) => {
    if (l >= c || r <= a || n >= d || s <= b) return [[a, b, c, d]];
    const x = Math.max(a, l), end = Math.min(c, r);
    return [[a, b, x, d], [end, b, c, d], [x, b, end, n], [x, s, end, d]]
      .filter(([x0, z0, x1, z1]) => x0 < x1 && z0 < z1);
  }), [rect]);
}

const boxes = [], rooms = [], ramps = [], waypoints = [];
function solid(rect, bottom, top, kind, props) {
  const [a, b, c, d] = local(rect);
  boxes.push({ min: [a, bottom, b], max: [c, top, d], kind, ...props });
}
const nav = (point, y) => waypoints.push(node(point, y));
for (const floor of [ground, upper]) {
  const y = floor.z;
  for (const room of floor.rooms) {
    rooms.push({ name: room.name, rect: local(room.rect), y });
    nav(middle(room.rect), y);
  }
  const spaces = [...floor.rooms.map(r => r.rect), ...floor.doors, ...floor.windows, ...floor.breakable_walls];
  for (const wall of subtract(footprint, spaces)) solid(wall, y, y + rise - 0.16, 'wall');
  for (const panel of floor.breakable_walls) solid(panel, y, y + rise - 0.16, 'panel');
  for (const pillar of floor.pillars ?? []) solid(pillar, y, y + rise - 0.16, 'pillar');
  for (const rect of floor.windows) {
    solid(rect, y, y + 0.9, 'sill');
    solid(rect, y + 2.1, y + rise - 0.16, 'lintel');
  }
  for (const door of floor.doors) {
    const [a, b, c, d] = door;
    const [x, z] = middle(door);
    nav([x, z], y);
    if (c - a < d - b || (c - a === d - b && a === 35)) {
      nav([a - 0.75, z], y);
      nav([c + 0.75, z], y);
    } else {
      nav([x, b - 0.75], y);
      nav([x, d + 0.75], y);
    }
    solid(door, y + 2.55, y + rise - 0.16, 'header');
  }
}

// Center a one-metre hatch in each marked region. Both faces refer to the
// same panel. An open hatch is a hole in the actual inter-storey slab.
const hatches = upper.floor_hatches.map(rect => {
  const [x, z] = middle(rect);
  return [x - 0.5, z - 0.5, x + 0.5, z + 0.5];
});
hatches.forEach((rect, index) => solid(rect, rise - 0.16, rise, 'hatch', { index }));
const holes = [upper.railed_void, ...hatches];
for (const stair of ground.stairs) {
  const [a, b, c, d] = stair.rect;
  const main = stair.name === 'main stairs';
  // The east wall of Dining requires a turning landing at the top.
  const low = main ? a : c, high = main ? c - 2 : a;
  const dir = Math.sign(high - low);
  const ramp = { low: low - cx, high: high - cx, z0: b - cz, z1: d - cz, rise };
  ramps.push(ramp);
  const x0 = Math.min(low, high), x1 = Math.max(low, high);
  holes.push([x0, b, x1, d]);
  const z = (b + d) / 2;
  nav([low - dir, z], 0);
  nav([high + dir, z], rise);
  for (const side of [b, d]) {
    // Guard rails keep the two entrances distinct. Vertical bars and
    // handrails are cosmetic, leaving sight lines across the stairs.
    solid([x0, side - 0.055, x1, side + 0.055], 0, rise + 1, 'stairSide', { movementOnly: true });
  }
  solid([high - 0.05, b, high + 0.05, d], 0, rise - 0.18, 'riser');
  solid([low - 0.05, b, low + 0.05, d], rise, rise + 1, 'guard');
  for (let i = 0; i < 20; i++) {
    const x = low + (high - low) * i / 20;
    const next = low + (high - low) * (i + 1) / 20;
    solid([Math.min(x, next), b, Math.max(x, next), d], 0, rise * (i + 1) / 20, 'tread');
  }
}
for (const rect of subtract(footprint, holes)) solid(rect, rise - 0.16, rise, 'slab');
solid(footprint, rise * 2 - 0.16, rise * 2, 'roof');
const [l, n, r, s] = upper.railed_void;
for (const rect of [[l,n,r,n+0.1], [l,s-0.1,r,s], [l,n,l+0.1,s], [r-0.1,n,r,s]]) {
  solid(rect, rise, rise + 1, 'guard');
}
for (const p of [[15,15],[15,22],[15,29],[33,15],[33,22],[34,26],[32,26],[31.8,19],
  [34,34],[34,42],[46,34],[46,42],[41,34],[41,42],[38,34]]) nav(p, rise);
for (const p of [[15,15],[15,22],[15,29],[23,29],[24,25],[32,25],[33,15],[33,22],
  [23,15],[25,22],[34,34],[34,42],[46,34],[46,42],[41,34],[41,42],[38,34]]) nav(p, 0);

// Low furnishings leave the authored doorways and objective zones clear.
for (const [y, pieces] of [[0, [
  [2,2,3.1,12], [2,30,4,33], [6,39,10,41], [14,8,17,10], [22,7,26,8.2],
  [29,1,33,2.2], [39.8,8,44.4,9.2], [48,7,51,10], [55,2,58,4],
  [15,16,17,18], [23,18,26,19.3], [15,25,17,27], [31,19,34,20.3],
  [38,25,40,28], [55,27,58,29], [15,34,17,37], [25,39,29,41], [55,39,58,42],
]], [rise, [
  [2,10,5,12], [3,18,5,21], [2,31,5,34], [16,7,18,10], [24,2,28,3],
  [34,7,37,9], [49,7,52,10], [38,26,40,29], [50,15,53,16.5], [54,27,58,29],
  [15,39,18,42], [26,34,29,36], [55,38,58,41],
]]]) {
  for (const rect of pieces) solid(rect, y, y + 0.94, 'cabinet');
}
const [west, north, east, south] = plan.exterior_yard.rect;
for (const rect of [[west,north,east,north+0.2], [west,south-0.2,east,south],
  [west,north,west+0.2,south], [east-0.2,north,east,south]]) solid(rect, 0, 1.35, 'fence');
for (const rect of [[-5,13,-2,16],[-6,26,-3,28],[-11,4,-8,7],[-9,37,-6,40],
  [12,-7,16,-5],[30,-9,32,-6],[50,-5,53,-3],[65,8,68,11],[69,28,71,33],
  [7,48,10,51],[32,47,35,50],[54,50,58,52]]) solid(rect, 0, 1.45, 'crate');
for (const rect of [[-13,32,-8,32.5],[21,-8,22,-3],[66,18,71,18.6],[41,49,42,54]]) solid(rect, 0, 1.8, 'garden');
for (const p of [[-7,20],[-7,24],[-11,11],[-12,28],[-13,2],[-8,-5],[3,-6],[18,-2],[24,-2],
  [37,-6],[47,-8],[65,-6],[63,22],[65,49],[42,46],[15,46],[-5,49],[-3,32],[-3,43]]) nav(p, 0);

const sites = Object.entries(plan.bomb_sites).map(([name, site]) => {
  const [a,,c] = site.plant_zone;
  const [x,z] = node(middle(site.plant_zone));
  return { name, x, z, y: plan.floors[site.floor].z, size: c - a };
});
const spawns = [], botExits = [], teamSpawns = { attack: [], defend: [] };
for (const side of ['attack','defend']) {
  const attacking = side === 'attack';
  const spec = plan.spawns[side + 'ers'];
  const [x,z] = middle(spec.rect ?? ground.rooms.find(room => room.name === spec.room).rect);
  for (const shift of [0,-1,1,-2,2]) {
    teamSpawns[side].push(spawns.length);
    spawns.push({ x: x - cx, z: z + shift * 1.7 - cz, y: 0, yaw: (attacking ? -1 : 1) * Math.PI / 2 });
    botExits.push(node(attacking ? [-6.8,21 + shift * 0.58] : [51.2,21.5 + shift * 0.58]));
  }
}
const botRoutes = [
  { attack: [[25,5],[40.8,14]], defend: [[48,5.5],[41,14]], guard: [[32,5.5],[38.5,3],[41,7]] },
  { attack: [[39,21.5],[51,37.5]], defend: [[46,21.5],[53.5,32]], guard: [[50.5,19],[56,23],[53.5,26]] },
].map((routes, i) => Object.fromEntries(Object.entries(routes).map(([key, points]) =>
  [key, points.map(p => node(p, sites[i].y))])));
for (const routes of botRoutes) waypoints.push(...Object.values(routes).flat());
export const bistro = {
  name: plan.name, floor: { width: east - west, depth: south - north },
  rooms, boxes, sites, spawns, teamSpawns, waypoints, ramps, rise, botExits, botRoutes,
  void: local(upper.railed_void), hatches: hatches.map(local), hatchHealth: 90,
};
