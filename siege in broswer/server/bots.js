import config from '../data/bots.json' with { type: 'json' };
import { filledSizes, fillKeys } from '../shared/lobby.js';
import { KEY, PITCH_LIMIT, RIFLE_ID, TICK_RATE, wrapAngle } from '../shared/network.js';
import { interaction, sideOf } from '../shared/rounds.js';
import { resolveLoadout } from '../shared/weapon.js';
import { pose } from '../shared/movement.js';
import { traceMap, traceBoxes } from '../shared/hitscan.js';
import { navigation, distance, point } from './navigation.js';

const rad = Math.PI / 180;
const ticks = seconds => Math.ceil(seconds * TICK_RATE);
const cone = Math.cos(config.visionDegrees * rad / 2);
const facing = (from, to) => Math.atan2(from.x - to.x, from.z - to.z);
const stock = resolveLoadout(RIFLE_ID).slots;
const orders = config.orders.map(item => resolveLoadout(item.weapon, item.slots));

// Perception returns only visible points. Check the torso and the actual
// offset eye so that a leaning or partially hidden opponent can be spotted.
export function sight(observer, enemy, world) {
  const { eye } = pose(observer.player, world.obstacles);
  const target = pose(enemy.player, world.obstacles);
  const { yaw, pitch } = observer.player;
  const body = [enemy.player.x, target.body.min[1] * 0.28 + target.body.max[1] * 0.72, enemy.player.z];
  for (const p of [body, target.eye]) {
    const dx = p[0] - eye[0], dy = p[1] - eye[1], dz = p[2] - eye[2];
    const length = Math.hypot(dx, dy, dz);
    if (!length || length > config.visionDistance) continue;
    const forward = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
    if (forward * Math.cos(pitch) + dy * Math.sin(pitch) < cone * length) continue;
    const ray = [dx / length, dy / length, dz / length];
    if (!traceMap(eye, ray, world.boxes, length)) {
      return { id: enemy.id, point: p, eye, ray, length,
        yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / length) };
    }
  }
}

function visibleEnemy(self, players, world) {
  let closest;
  for (const other of players) {
    if (!other.health || self.team === other.team) continue;
    const seen = sight(self, other, world);
    if (seen && (!closest || seen.length < closest.length)) closest = seen;
  }
  return closest;
}

function allyInFront(self, players, world, look) {
  return players.some(other => {
    if (other === self || other.team !== self.team || !other.health) return false;
    const { body, head } = pose(other.player, world.obstacles);
    return traceBoxes(look.eye, look.ray, [body, head], look.length);
  });
}

// Bot identities never come from the network. Their symbols are local keys
// in the same session map as human peers and cannot be supplied over JSON.
export function fillBots(world, settings, nextId) {
  const humans = [0, 0];
  for (const s of world.sessions.values()) humans[s.team]++;
  const totals = filledSizes(settings, humans);
  for (const team of [0, 1]) {
    for (let i = humans[team]; i < totals[team]; i++) {
      const peer = Symbol('bot');
      world.receive(peer, { type: 'join', slots: stock });
      const s = world.sessions.get(peer);
      s.id = nextId++;
      s.team = team;
      s.bot = new Bot(settings[fillKeys[team]], i, navigation(world.rounds.map));
    }
  }
}

export function stepBots(world) {
  const players = [...world.sessions.values()];
  for (const [peer, s] of world.sessions) {
    if (!s.bot || !s.health) continue;
    const request = s.bot.decide(s, players, world);
    if (request) world.receive(peer, request);
  }
}

class Bot {
  constructor(level, index, nav) {
    this.level = config.levels[level];
    this.index = index;
    this.nav = nav;
  }

  reset(s, round) {
    this.serial = round.serial;
    this.state = 'buy';
    this.elapsed = 0;
    this.health = s.health;
    this.target = this.goal = this.hide = undefined;
    this.coverUntil = this.holdUntil = 0;
    this.pushUntil = this.blocked = this.stationary = 0;
    this.post = this.bomb = undefined;
    this.patrol = 0;
    this.attack = sideOf(round, s.team) === 'attack';
    // Clear the spawn row before cutting across to a different lane.
    this.exit = point(round.map.botExits[s.spawn]);
    // Attack together via two entrances. Defenders split between sites.
    const n = round.map.sites.length;
    this.siteIndex = this.attack ? (round.number - 1) % n : this.index % n;
    const routes = round.map.botRoutes[this.siteIndex];
    const approaches = routes[this.attack ? 'attack' : 'defend'];
    const lane = this.attack ? this.index + 1 - this.siteIndex : Math.floor(this.index / n);
    this.approach = point(approaches[lane % approaches.length]);
  }

  // Turn before walking, then steer with the ordinary forward key.
  walk(s, goal, state, sprint = false) {
    this.state = state;
    const p = s.player;
    if (this.goal !== goal) {
      this.goal = goal;
      this.path = this.nav.route(p, goal);
    }
    while (this.path.length && distance(p, this.path[0]) < 0.083) this.path.shift();
    if (!this.path.length) return this.input(s);
    const next = this.path[0];
    const yaw = facing(p, next);
    const aligned = Math.abs(wrapAngle(yaw - p.yaw)) < 0.10;
    const keys = aligned ? KEY.W | (sprint && distance(p, next) > 1 ? KEY.sprint : 0) : 0;
    return this.input(s, keys, yaw);
  }

  input(s, keys = 0, yaw = s.player.yaw, pitch = 0) {
    const limit = 6 / TICK_RATE;
    const turn = Math.min(limit, Math.max(-limit, wrapAngle(yaw - s.player.yaw)));
    const low = this.state === 'cover' && s.gun.ammo < s.loadout.stats.magazine / 3;
    if (!(keys & KEY.use) && (low || !s.gun.ammo) && s.gun.reserve) keys |= KEY.reload;
    return {
      type: 'input', seq: s.received + 1, stance: 'stand', lean: 0, keys,
      yaw: wrapAngle(s.player.yaw + turn),
      pitch: Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, pitch)),
    };
  }

  engage(s, look, players, world) {
    this.state = 'engage';
    if (this.target !== look.id) {
      this.target = look.id;
      this.readyAt = this.elapsed + ticks(this.level.reactionSeconds);
      this.adjustAt = 0;
    }
    // Keep an error across a short burst. The normal weapon simulation adds
    // spread and recoil, and enforces reloads and the maximum fire rate.
    if (this.elapsed >= this.adjustAt) {
      const error = this.level.errorDegrees * rad;
      this.horizontal = (Math.random() * 2 - 1) * error;
      this.vertical = (Math.random() * 2 - 1) * error;
      this.adjustAt = this.elapsed + ticks(0.23);
    }
    const yaw = look.yaw + this.horizontal;
    const pitch = look.pitch + this.vertical;
    let keys = KEY.aim;
    const cycle = (this.elapsed - this.readyAt) % ticks(0.95);
    const burst = cycle < ticks(0.20 + this.level.aggression * 0.42);
    const obstructed = allyInFront(s, players, world, look);
    this.blocked = obstructed ? this.blocked + 1 : 0;
    if (this.elapsed >= this.readyAt && burst && Math.abs(wrapAngle(yaw - s.player.yaw)) < 0.08 &&
        !s.gun.cooldown && !s.gun.triggerHeld && !obstructed) keys |= KEY.fire;
    // Break up a queue behind a teammate, or a long exchange at range,
    // by resuming the current route before looking for another engagement.
    if (++this.stationary >= ticks(4.7 - this.level.aggression * 2) || this.blocked > ticks(0.45)) {
      this.pushUntil = this.elapsed + ticks(0.65 + 0.15 * this.index);
    }
    return this.input(s, keys, yaw, pitch);
  }

  patrolSite(s, round) {
    const routes = round.map.botRoutes[this.siteIndex];
    if (!this.post || (this.holdUntil && this.elapsed >= this.holdUntil)) {
      this.post = point(routes.guard[(this.index + this.patrol++) % routes.guard.length]);
      this.holdUntil = 0;
    }
    if (distance(s.player, this.post) > 0.3) return this.walk(s, this.post, 'patrol');
    this.state = 'hold';
    if (!this.holdUntil) this.holdUntil = this.elapsed + ticks(config.holdSeconds * (1.5 - this.level.aggression));
    const incoming = routes[this.attack ? 'defend' : 'attack'];
    const angle = facing(s.player, point(incoming[this.patrol % incoming.length]));
    return this.input(s, 0, angle + 0.55 * Math.sin(this.elapsed / 27));
  }

  decide(s, players, world) {
    const round = world.rounds;
    if (this.serial !== round.serial) {
      this.reset(s, round);
      if (round.phase === 'buy') {
        const { weapon, slots } = orders.find(order => order.price <= s.money);
        return { type: 'buy', serial: round.serial, weapon, slots };
      }
    }
    if (round.phase !== 'live' && round.phase !== 'planted') return;
    this.elapsed++;
    const p = s.player;
    const hit = s.health < this.health;
    this.health = s.health;
    const bomb = round.bomb;
    const urgent = bomb && !this.attack && round.left <= ticks(round.rules.defuseSeconds + 3);
    const action = interaction(round, { ...p, team: s.team }, round.map, round.rules);
    // A player already using the objective takes priority. Break simultaneous
    // bot requests by ID so they cannot repeatedly interrupt each other.
    const busy = players.some(other => other !== s && other.team === s.team && other.useTicks > 0 &&
      (!s.useTicks || !other.bot || other.id < s.id));
    const use = action && !busy && !s.gun.reloadLeft;
    const look = this.elapsed > Math.max(ticks(config.spawnRunSeconds), this.pushUntil) &&
      visibleEnemy(s, players, world);
    if (!look) this.blocked = this.stationary = 0;

    if (use && (urgent || s.useTicks || !look)) {
      this.state = action.action;
      this.target = undefined;
      return this.input(s, KEY.use);
    }
    if (!urgent && look && (hit || !s.gun.ammo) && this.elapsed > this.coverUntil + TICK_RATE &&
        (!s.gun.ammo || Math.random() > this.level.aggression)) {
      this.hide = this.nav.cover(p, look.point);
      if (this.hide) this.coverUntil = this.elapsed + ticks(config.coverSeconds);
    }
    if (!urgent && this.hide && this.elapsed < this.coverUntil) {
      this.target = undefined;
      return this.walk(s, this.hide, 'cover', true);
    }
    if (!urgent && look && (s.gun.ammo || s.gun.reserve)) return this.engage(s, look, players, world);
    this.target = undefined;

    if (bomb) {
      const site = round.map.sites.findIndex(site => site.name === bomb.site);
      if (this.siteIndex !== site) {
        this.siteIndex = site;
        this.post = undefined;
      }
      if (!this.attack && !busy) {
        // A human may plant flush against a wall. In that case approach
        // a reachable point inside the normal interaction radius.
        if (this.bomb !== bomb) {
          this.bomb = bomb;
          this.destination = bomb;
          if (!this.nav.route(p, bomb).length) {
            for (let i = 0; i < 8; i++) {
              const angle = i * Math.PI / 4;
              const to = { x: bomb.x + Math.cos(angle), y: bomb.y, z: bomb.z + Math.sin(angle) };
              if (interaction(round, { ...to, team: s.team }, round.map, round.rules) && this.nav.route(p, to).length) {
                this.destination = to;
                break;
              }
            }
          }
        }
        return this.walk(s, this.destination, 'retake', true);
      }
    } else {
      if (this.exit && distance(p, this.exit) < 0.25) this.exit = undefined;
      if (this.exit) return this.walk(s, this.exit, 'advance', true);
      if (this.approach && distance(p, this.approach) < 0.3) this.approach = undefined;
      const sprint = this.level.aggression >= 0.5 || this.elapsed < ticks(config.spawnRunSeconds);
      if (this.approach) return this.walk(s, this.approach, 'advance', sprint);
      if (this.attack && !busy) return this.walk(s, round.map.sites[this.siteIndex], 'advance', sprint);
    }
    return this.patrolSite(s, round);
  }
}
