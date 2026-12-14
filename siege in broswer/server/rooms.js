import { randomInt } from 'node:crypto';
import { capacities, defaults, difficulties, filledSizes, limits, matchRules, validCode, validOption } from '../shared/lobby.js';
import { SNAPSHOT_INTERVAL, RIFLE_ID } from '../shared/network.js';
import { resolveLoadout } from '../shared/weapon.js';
import { GameWorld } from './world.js';
import { fillBots, stepBots } from './bots.js';
import { bistro } from '../shared/bistro.js';

const stock = resolveLoadout(RIFLE_ID).slots;
const makeCode = () => Array.from({ length: limits.codeLength },
  () => limits.alphabet[randomInt(limits.alphabet.length)]).join('');

function exact(data, ...fields) {
  return Object.keys(data).length === fields.length + 1 &&
    fields.every(key => Object.hasOwn(data, key));
}

function roster(room) {
  return [...room.members.values()];
}

function counts(room) {
  const n = [0, 0];
  for (const p of room.members.values()) n[p.team]++;
  return n;
}

// A socket belongs to just one room until it disconnects. The local
// quick-play world has no lobby, code or host and stays independently usable.
export class Rooms {
  constructor(map, send) {
    this.map = map;
    this.send = send;
    this.quick = { quick: true, world: new GameWorld(map) };
    this.maps = new Map([['foundry', map], ['bistro', bistro]]);
    this.sessionsByMap = new Map([['foundry', this.quick]]);
    this.rooms = new Map();
    this.membership = new Map();
  }

  error(peer, message) {
    this.send(peer, { type: 'roomError', message });
    return true;
  }

  publish(room, notice = '') {
    const players = roster(room);
    const host = room.members.get(room.host).id;
    for (const [peer, member] of room.members) {
      this.send(peer, {
        type: 'lobby', code: room.code, self: member.id, host,
        players, settings: room.settings, map: room.map, notice,
      });
    }
    return true;
  }

  enter(peer, data, map) {
    const solo = data.type === 'botMatch';
    const create = data.type === 'createRoom' || solo;
    if (solo) {
      if (!exact(data, 'difficulty') || !difficulties.includes(data.difficulty)) return false;
    } else if (!(create ? exact(data, 'name') : exact(data, 'name', 'code')) ||
        typeof data.name !== 'string' || data.name.length > limits.nameLength ||
        !/^[\p{L}\p{N} _-]*$/u.test(data.name)) return false;
    let room;
    if (create) {
      if (this.rooms.size >= limits.maxRooms) return this.error(peer, 'No room slots available. Try again later.');
      let code;
      do code = makeCode(); while (this.rooms.has(code));
      room = { code, solo, map, host: peer, members: new Map(), nextId: 1, settings: { ...defaults }, world: null };
      if (solo) {
        Object.assign(room.settings, {
          attackers: limits.maxTeamSize, defenders: limits.maxTeamSize,
          attackBots: data.difficulty, defendBots: data.difficulty,
        });
      }
      this.rooms.set(code, room);
    } else {
      if (!validCode(data.code)) return this.error(peer, 'Check the six-character room code.');
      room = this.rooms.get(data.code);
      if (!room || room.solo) return this.error(peer, 'Room not found. Check the code or ask the host for a new link.');
      if (room.world) return this.error(peer, 'Match in progress. Join when the players return to the lobby.');
    }
    const size = capacities(room.settings);
    const used = counts(room);
    const team = [0, 1].filter(i => used[i] < size[i]).sort((a, b) => used[a] - used[b])[0];
    if (team === undefined) return this.error(peer, 'This room is full.');
    const id = room.nextId++;
    let name = solo ? 'Player' : data.name.trim() || 'Player ' + String(id).padStart(2, '0');
    if (roster(room).some(p => p.name.toLowerCase() === name.toLowerCase())) name += ' #' + id;
    room.members.set(peer, { id, name, team });
    this.membership.set(peer, room);
    return solo ? this.start(room) : this.publish(room);
  }

  configure(room, peer, data) {
    // A final input can still be in transit when the server returns everyone
    // to the lobby. Ignore it equally for guests and the host.
    if (['pause', 'join', 'input', 'buy', 'spectate'].includes(data.type)) return true;
    if (room.host !== peer) return this.error(peer, 'Only the host can change this lobby.');
    if (data.type === 'option') {
      if (!exact(data, 'key', 'value') || typeof data.key !== 'string' ||
          !validOption(data.key, data.value)) return this.error(peer, 'Invalid match setting.');
      const settings = { ...room.settings, [data.key]: data.value };
      const size = capacities(settings);
      if (counts(room).some((n, i) => n > size[i])) {
        return this.error(peer, 'Move a player before shrinking that team.');
      }
      room.settings = settings;
      return this.publish(room);
    }
    if (data.type === 'assign') {
      if (!exact(data, 'id', 'team', 'swap') || ![0, 1].includes(data.team)) return false;
      const member = roster(room).find(p => p.id === data.id);
      const other = roster(room).find(p => p.id === data.swap);
      if (!member || member.team === data.team) return this.error(peer, 'Choose a player on the other team.');
      if (data.swap !== null) {
        if (!other || other.team !== data.team) return this.error(peer, 'That player is no longer available.');
        other.team = member.team;
      } else if (counts(room)[data.team] >= capacities(room.settings)[data.team]) {
        return this.error(peer, 'Team full. Select another player to swap places.');
      }
      member.team = data.team;
      return this.publish(room);
    }
    if (data.type === 'start' && exact(data)) {
      return this.start(room);
    }
    return false;
  }

  start(room) {
    if (filledSizes(room.settings, counts(room)).includes(0)) {
      return this.error(room.host, 'Add a player or enable bot fill on each team.');
    }
    const world = new GameWorld(this.maps.get(room.map), matchRules(room.settings));
    for (const [socket, member] of room.members) {
      world.receive(socket, { type: 'join', slots: stock });
      const session = world.sessions.get(socket);
      session.team = member.team;
      session.id = member.id;
      session.name = member.name;
    }
    fillBots(world, room.settings, room.nextId);
    world.botCount = world.sessions.size - room.members.size;
    world.rounds.begin([...world.sessions.values()]);
    room.world = world;
    for (const socket of room.members.keys()) this.joined(socket, world, true);
    return true;
  }

  joined(peer, world, launch = false) {
    const session = world.sessions.get(peer);
    this.send(peer, {
      type: 'joined', launch, count: world.sessions.size, bots: world.botCount, map: world.rounds.map.name.toLowerCase(),
      self: world.state(session), round: world.rounds.snapshot(), board: world.board(),
      ...world.personal(session),
    });
  }

  receive(peer, data) {
    if (!data || typeof data.type !== 'string' || Array.isArray(data)) return false;
    let room = this.membership.get(peer);
    if (!room) {
      // Only the initial launch can select a built-in map. Guests inherit
      // the host's choice, including when joining by code from another map.
      const map = Object.hasOwn(data, 'map') ? data.map : 'foundry';
      if (!this.maps.has(map)) return false;
      if (data.type !== 'joinRoom' && Object.hasOwn(data, 'map')) {
        data = { ...data };
        delete data.map;
      }
      if (['createRoom', 'joinRoom', 'botMatch'].includes(data.type)) return this.enter(peer, data, map);
      if (data.type !== 'join') return false;
      if (!this.sessionsByMap.has(map)) {
        this.sessionsByMap.set(map, { quick: true, world: new GameWorld(this.maps.get(map)) });
      }
      room = this.sessionsByMap.get(map);
    }
    if (!room.world) return this.configure(room, peer, data);
    if (['option', 'assign', 'start'].includes(data.type)) return false;
    if (!room.world.receive(peer, data)) return false;
    if (data.type === 'join') {
      this.membership.set(peer, room);
      this.joined(peer, room.world);
    }
    return true;
  }

  remove(peer) {
    const room = this.membership.get(peer);
    if (!room) return;
    this.membership.delete(peer);
    room.world?.remove(peer);
    if (room.quick) return;
    room.members.delete(peer);
    if (!room.members.size) {
      this.rooms.delete(room.code);
      return;
    }
    if (room.host === peer) room.host = room.members.keys().next().value;
    if (!room.world) this.publish(room);
  }

  tickRoom(room) {
    const { world } = room;
    if (!world?.sessions.size) return;
    const previous = world.rounds.phase;
    if (world.botCount) stepBots(world);
    world.step();
    // Custom matches return to the same waiting room for a host-led rematch.
    if (!room.quick && (world.rounds.phase === 'warmup' ||
        (previous === 'match' && world.rounds.phase !== 'match'))) {
      room.world = null;
      if (room.solo) {
        this.send(room.host, { type: 'soloEnd' });
        this.remove(room.host);
        return;
      }
      this.publish(room, previous === 'match' ? 'Match finished.' : 'Waiting for players on both teams.');
      return;
    }
    if (world.tick % SNAPSHOT_INTERVAL) return;
    const frame = world.snapshot();
    for (const [peer, session] of world.sessions) {
      if (!session.bot) this.send(peer, world.frameFor(session, frame));
    }
  }

  step() {
    for (const quick of this.sessionsByMap.values()) this.tickRoom(quick);
    for (const room of this.rooms.values()) this.tickRoom(room);
  }
}
