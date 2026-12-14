import { createPlayer, movementObstacles, stances } from '../shared/movement.js';
import { attachments, createWeapon, resolveLoadout, weapons } from '../shared/weapon.js';
import { MAX_KEYS, PITCH_LIMIT, RIFLE_ID, TICK_RATE, setIntent, simulateInput, simulateWeapon } from '../shared/network.js';
import mode from '../data/mode.json' with { type: 'json' };
import { resolveShots } from './combat.js';
import { playable } from '../shared/rounds.js';
import { Rounds } from './rounds.js';
import { spectatorFrame, watch } from './spectating.js';

const slots = Object.keys(attachments);
const controls = ['type', 'seq', 'keys', 'yaw', 'pitch', 'stance', 'lean'];
const maxQueue = 12;

// Keep public match information separate from positions and private state.
function identity(s) {
  const name = s.name || (s.bot ? 'Bot ' : 'Player ') + String(s.id).padStart(2, '0');
  return { id: s.id, team: s.team, name };
}

function exact(obj, fields) {
  return obj !== null && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === fields.length && fields.every(field => Object.hasOwn(obj, field));
}

function validInput(data, last) {
  return exact(data, controls) && Number.isSafeInteger(data.seq) && data.seq === last + 1 &&
    Number.isInteger(data.keys) && data.keys >= 0 && data.keys <= MAX_KEYS &&
    Number.isFinite(data.yaw) && Math.abs(data.yaw) <= Math.PI &&
    Number.isFinite(data.pitch) && Math.abs(data.pitch) <= PITCH_LIMIT &&
    typeof data.stance === 'string' && Object.hasOwn(stances, data.stance) &&
    [-1, 0, 1].includes(data.lean);
}

function validSlots(choices) {
  return exact(choices, slots) && slots.every(slot => {
    const id = choices[slot];
    return id === null || (typeof id === 'string' && Object.hasOwn(attachments[slot], id));
  });
}

// A session owns its identity for the lifetime of its socket.
// The transport only passes decoded input here, never a dt or a player ID.
export class GameWorld {
  constructor(map, rules = mode) {
    this.rounds = new Rounds(map, rules);
    this.spawns = map.spawns;
    this.boxes = map.boxes;
    this.impacts = [];
    this.shots = [];
    this.feed = [];
    this.obstacles = movementObstacles(map.boxes, map);
    this.resetHatches();
    this.sessions = new Map();
    this.botCount = 0;
    this.tick = 0;
    this.nextId = 1;
  }

  resetHatches() {
    const map = this.rounds.map;
    if (!map.hatches) return;
    this.hatchSerial = this.rounds.serial;
    this.hatchHealth = map.hatches.map(() => map.hatchHealth);
    this.boxes = map.boxes.slice();
    this.obstacles.open = 0;
  }

  hitSurface([x, y, z], damage) {
    const map = this.rounds.map;
    if (!map.hatches || y < map.rise - 0.161 || y > map.rise + 0.001) return;
    const i = map.hatches.findIndex(([a,b,c,d]) => x > a && x < c && z > b && z < d);
    if (i < 0 || this.hatchHealth[i] <= 0) return;
    this.hatchHealth[i] -= damage;
    if (this.hatchHealth[i] > 0) return;
    this.obstacles.open |= 1 << i;
    const index = this.boxes.findIndex(b => b.kind === 'hatch' && b.index === i);
    this.boxes.splice(index, 1);
  }

  receive(peer, data) {
    let session = this.sessions.get(peer);
    if (data?.type === 'join') {
      if (session?.active || !exact(data, ['type', 'slots']) || !validSlots(data.slots)) return false;
      if (!session) {
        const taken = new Set([...this.sessions.values()].map(s => s.spawn));
        const spawn = this.spawns.findIndex((_, index) => !taken.has(index));
        if (spawn < 0) return false;
        session = {
          id: this.nextId++, spawn, player: createPlayer({ pitch: 0, ...this.spawns[spawn] }),
          health: this.rounds.rules.startingHealth,
          received: 0, ack: 0, queue: [],
        };
        this.rounds.admit(session, [...this.sessions.values()]);
        this.sessions.set(peer, session);
      }
      session.practice = resolveLoadout(RIFLE_ID, data.slots);
      if (this.rounds.phase === 'warmup' && session.health > 0) {
        const loadout = session.practice;
        if (!session.gun) session.gun = createWeapon(loadout.stats);
        else if (session.loadout.slots.sight !== loadout.slots.sight) {
          // A different sight must complete its own aim transition.
          session.gun.aim = 0;
        }
        session.loadout = loadout;
      }
      session.active = true;
      return true;
    }
    // The buy dialog can be open while the pointer is released.
    if (session && data?.type === 'buy') {
      if (!exact(data, ['type', 'weapon', 'slots', 'serial']) ||
        typeof data.weapon !== 'string' || !Object.hasOwn(weapons, data.weapon) ||
        !validSlots(data.slots) || !Number.isSafeInteger(data.serial)) return false;
      this.rounds.buy(session, data);
      return true;
    }
    if (!session?.active) return false;
    if (data?.type === 'spectate') {
      if (!exact(data, ['type', 'step']) || ![-1, 1].includes(data.step)) return false;
      if (!session.health) watch(session, [...this.sessions.values()], data.step);
      return true;
    }
    if (data?.type === 'pause' && exact(data, ['type'])) {
      // Keep the last validated toggle even when focus changed between ticks.
      const last = session.queue.at(-1);
      if (last) setIntent(session.player, last, this.obstacles);
      session.active = false;
      session.useTicks = 0;
      session.queue.length = 0;
      session.ack = session.received;
      session.player.sprinting = false;
      return true;
    }
    if (data?.type !== 'input' || !validInput(data, session.received)) return false;
    session.received = data.seq;
    // Valid input may have been in flight when the elimination happened.
    if (!session.health || !playable(this.rounds.phase)) {
      session.ack = data.seq;
      return true;
    }
    // Limit jitter backlog. Saturating the queue only discards old inputs.
    if (session.queue.length >= maxQueue) session.queue.shift();
    session.queue.push(data);
    return true;
  }

  step() {
    this.advance();
    if (this.hatchHealth && this.hatchSerial !== this.rounds.serial) this.resetHatches();
  }

  advance() {
    this.tick++;
    if (!this.sessions.size) return;
    const players = [...this.sessions.values()];
    if (!playable(this.rounds.phase)) return this.rounds.step(players);
    const shots = [];
    for (const session of players) {
      session.keys = undefined;
      if (!session.health) continue;
      const { player, gun, loadout: { stats } } = session;
      const input = session.queue.shift();
      if (input) {
        session.keys = input.keys;
        simulateInput(player, input, this.obstacles, stats.speedScale);
        session.ack = input.seq;
      } else if (player.sprinting || (player.y && this.obstacles.open) ||
          player.height !== stances[player.stance].height || player.lean !== player.leanTarget) {
        simulateInput(player, { ...player, keys: 0, lean: player.leanTarget }, this.obstacles, stats.speedScale);
      }
      // Reload and recoil advance on the server clock even when input stops.
      // A missing command never repeats a previous trigger press.
      const triggerHeld = gun.triggerHeld;
      for (const direction of simulateWeapon(gun, stats, player, input?.keys ?? 0)) {
        shots.push({ shooter: session, direction });
        this.shots.push({ source: session.id, weapon: session.loadout.weapon, volume: stats.soundScale });
      }
      if (!input && session.active) gun.triggerHeld = triggerHeld;
    }
    if (shots.length) resolveShots(shots, players, this.obstacles, this.boxes, this.impacts, this.rounds,
      (shooter, victim) => this.confirm(shooter, victim), (point, damage) => this.hitSurface(point, damage));
    this.rounds.step(players);
  }

  confirm(shooter, victim) {
    const tick = this.tick, serial = this.rounds.serial;
    // Only the shooter's private state carries this receipt. It discloses
    // neither the victim's position nor their remaining health.
    shooter.hit = { tick, serial, lethal: !victim.health, friendly: shooter.team === victim.team };
    if (victim.health) return;
    this.feed.unshift({ tick, serial, killer: identity(shooter), victim: identity(victim), weapon: shooter.loadout.weapon });
    if (this.feed.length > 5) this.feed.pop();
  }

  board() {
    return Array.from(this.sessions.values(), s => ({
      ...identity(s), bot: Boolean(s.bot), alive: s.health > 0,
      kills: s.kills, deaths: s.deaths, objectives: s.objectives,
    }));
  }

  state(session) {
    const { id, player, ack, health, gun, loadout } = session;
    return {
      ...player, id, ack, alive: health > 0, team: session.team, weapon: loadout.weapon, bot: Boolean(session.bot),
      kickYaw: gun.kickYaw, kickPitch: gun.kickPitch,
      zoom: 1 + (loadout.stats.zoom - 1) * gun.aim,
    };
  }

  personal(session) {
    const hit = session.hit;
    return {
      openHatches: this.obstacles.open,
      hit: hit && hit.serial === this.rounds.serial && this.tick - hit.tick < TICK_RATE / 2 ? hit : null,
      health: session.health, gun: { ...session.gun }, slots: session.loadout.slots,
      money: session.money, paid: session.paid, reward: session.reward,
      participating: session.participating, useTicks: session.useTicks,
    };
  }

  snapshot() {
    this.feed = this.feed.filter(e => e.serial === this.rounds.serial && this.tick - e.tick < 5 * TICK_RATE);
    return {
      type: 'state', tick: this.tick, round: this.rounds.snapshot(),
      count: this.sessions.size, bots: this.botCount,
      board: this.board(), feed: [...this.feed], shots: this.shots.splice(0),
      players: [...this.sessions.values()].map(session => this.state(session)),
      impacts: this.impacts.splice(0),
    };
  }

  frameFor(session, frame) {
    const view = session.health ? frame : spectatorFrame(this, session, frame);
    return { ...view, ...this.personal(session) };
  }

  remove(peer) {
    this.sessions.delete(peer);
    if (!this.sessions.size) {
      this.impacts.length = this.shots.length = this.feed.length = 0;
      this.rounds.reset();
      this.resetHatches();
    }
  }
}
