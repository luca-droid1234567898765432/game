import test from 'node:test';
import assert from 'node:assert/strict';
import { bistro as map } from '../shared/bistro.js';
import { createPlayer, move, movementObstacles, pose } from '../shared/movement.js';
import { interaction } from '../shared/rounds.js';
import { KEY, RIFLE_ID, STEP } from '../shared/network.js';
import { resolveLoadout } from '../shared/weapon.js';
import { traceMap } from '../shared/hitscan.js';
import { navigation, point } from '../server/navigation.js';
import { Rooms } from '../server/rooms.js';
import { GameWorld } from '../server/world.js';
import foundry from '../data/maps/foundry.json' with { type: 'json' };
import mode from '../data/mode.json' with { type: 'json' };

const join = { type: 'join', slots: resolveLoadout(RIFLE_ID).slots };
const walls = movementObstacles(map.boxes, map);
const upper = map.rise;

test('all 24 rooms, spawns, doors and both floors share one connected bot graph', () => {
  const graph = navigation(map);
  assert.equal(map.rooms.length, 24);
  for (const { name, rect: [a,b,c,d], y } of map.rooms) {
    assert.ok(graph.nodes.some(p => p.y === y && p.x > a && p.x < c && p.z > b && p.z < d), name);
  }
  for (const to of graph.nodes) assert.ok(graph.route(map.spawns[0], to).length, JSON.stringify(to));
  for (const from of map.spawns) {
    for (const site of map.sites) assert.ok(graph.route(from, site).length);
  }
  for (const routes of map.botRoutes) {
    for (const p of Object.values(routes).flat()) assert.ok(graph.route(map.spawns[0], point(p)).length);
  }
});

test('stairs change height continuously in both directions, with no entry through side rails', () => {
  for (const { low, high, z0, z1 } of map.ramps) {
    for (const ascending of [true,false]) for (const sprint of [true,false]) {
      const dir = Math.sign(high-low) * (ascending ? 1 : -1);
      const p = createPlayer({ x: (ascending ? low : high)-dir, y: ascending ? 0 : upper,
        z: (z0+z1)/2, yaw: -dir*Math.PI/2 });
      let halfway = false;
      for (let i=0; i<180; i++) {
        const before = p.y;
        move(p, { forward: 1, sprint }, STEP, walls);
        assert.ok(Math.abs(p.y-before) < 0.05);
        if (p.y > 1.5 && p.y < 1.7) halfway = true;
      }
      assert.ok(halfway);
      assert.equal(p.y, ascending ? upper : 0);
      assert.equal(pose(p,walls).body.min[1], p.y);
    }
    const p = createPlayer({x:(low+high)/2, z:z0-0.8, yaw:Math.PI});
    move(p,{forward:1},0.5,walls);
    assert.ok(p.z < z0);
  }
});

test('railed opening permits sight between floors, slabs block it and players stay on the balcony', () => {
  const down = (x,z) => traceMap([x,4.8,z],[0,-1,0],map.boxes,4);
  assert.equal(down(-6,0), null);
  assert.equal(down(24,0).point[1],upper);
  const p = createPlayer({x:-15,y:upper,z:0,yaw:-Math.PI/2});
  move(p,{forward:1},1,walls);
  assert.ok(p.x < map.void[0]);
  assert.equal(p.y,upper);
  // The serving counter opens between the 0.9 m sill and 2.1 m lintel.
  for (const y of [0.8,1.7,2.2]) {
    assert.equal(Boolean(traceMap([2,y,-8],[0,0,-1],map.boxes,5)),y !== 1.7);
  }
});

test('plant and defuse checks distinguish Staff room from Office at the same horizontal position', () => {
  const office = map.sites[1];
  const attack = {phase:'live',attackTeam:0};
  const planted = {phase:'planted',attackTeam:0,bomb:{...office,site:'B'}};
  for (const y of [0,upper]) {
    const player = {...office,y};
    assert.equal(interaction(attack,{...player,team:0},map,mode)?.action,y ? 'plant' : undefined);
    assert.equal(interaction(planted,{...player,team:1},map,mode)?.action,y ? 'defuse' : undefined);
  }
});

test('server resolves hatch damage per world, drops a stationary player and restores the panel on reset', () => {
  const world = new GameWorld(map);
  const other = new GameWorld(map);
  world.receive('a',join);
  const s = world.sessions.get('a');
  const [a,b] = map.hatches[0];
  Object.assign(s.player,{ x:a+0.5,z:b+0.5,y:upper,pitch:-1.555,yaw:0 });
  const down = () => traceMap([a+0.5,4,b+0.5],[0,-1,0],world.boxes,2);
  assert.ok(down());
  for (let i=1;i<=60 && !world.obstacles.open;i++) {
    assert.ok(world.receive('a',{type:'input',seq:i,keys:KEY.fire,stance:'stand',lean:0,yaw:0,pitch:-1.555}));
    world.step();
  }
  assert.equal(world.personal(s).openHatches,1);
  assert.equal(down(),null);
  assert.equal(other.obstacles.open,0);
  assert.equal(other.boxes.length,map.boxes.length);
  for(let i=0;i<60;i++) world.step();
  assert.equal(s.player.y,0);
  world.remove('a');
  assert.ok(down());
  assert.equal(world.obstacles.open,0);
});

test('map selection isolates quick play, persists on resume and cannot be overridden by guests', () => {
  const last = new Map();
  const hub = new Rooms(foundry,(peer,data)=>last.set(peer,data));
  for (const id of [42,'constructor','__proto__','unknown',['bistro'],null]) {
    assert.equal(hub.receive('fake',{...join,map:id}),false);
  }
  hub.receive('a',join);
  hub.receive('b',{...join,map:'bistro'});
  assert.equal(last.get('a').count,1);
  assert.equal(last.get('b').count,1);
  assert.equal(hub.receive('b',{type:'pause'}),true);
  assert.equal(hub.receive('b',{...join,map:'foundry'}),false);
  assert.equal(hub.receive('b',join),true);
  assert.equal(last.get('b').map,'bistro');
  hub.receive('host',{type:'createRoom',name:'H',map:'bistro'});
  const guest = {type:'joinRoom',name:'G',code:last.get('host').code};
  assert.equal(hub.receive('guest',{...guest,map:'foundry'}),false);
  assert.ok(hub.receive('guest',guest));
  assert.equal(last.get('guest').map,'bistro');
  assert.ok(hub.receive('host',{type:'start'}));
  assert.equal(last.get('guest').map,'bistro');
  assert.equal(hub.receive('guest',{type:'input',seq:1,keys:0,yaw:0,pitch:0,lean:0,stance:'stand',y:3.2}),false);
  hub.receive('solo',{type:'botMatch',map:'bistro',difficulty:'medium'});
  assert.equal(last.get('solo').bots,9);
  assert.equal(last.get('solo').map,'bistro');
});

test('unopposed bot can ascend to B and complete a server-validated plant', () => {
  const hub = new Rooms(foundry,()=>{});
  const send = msg => assert.ok(hub.receive('host',msg));
  send({type:'createRoom',name:'Observer',map:'bistro'});
  send({type:'assign',team:1,id:1,swap:null});
  for (const [key,value] of Object.entries({attackers:1,defenders:1,buyPhase:false,attackBots:'medium'})) {
    send({type:'option',key,value});
  }
  send({type:'start'});
  const world = hub.membership.get('host').world;
  world.rounds.number = 2;
  Object.assign(world.sessions.get('host').player,{x:-42,z:29});
  for (let i=0;i<1800 && !world.rounds.bomb;i++) hub.step();
  assert.equal(world.rounds.bomb?.site,'B');
  assert.equal(world.rounds.bomb?.y,upper);
});
