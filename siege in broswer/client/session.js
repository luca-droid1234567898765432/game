import { KEY, SOCKET_PATH, STEP, TICK_RATE, simulateInput } from '../shared/network.js';
import { playable } from '../shared/rounds.js';
import { reconcile, sampleSnapshots } from './prediction.js';

const delayTicks = 6;
const status = document.querySelector('#connection');
const mode = document.querySelector('.mode');

function keyMask(keys) {
  let mask = 0;
  for (const code of ['W', 'S', 'A', 'D']) {
    if (keys.has('Key' + code)) mask |= KEY[code];
  }
  if (keys.has('ShiftLeft') || keys.has('ShiftRight')) mask |= KEY.sprint;
  if (keys.has('KeyF')) mask |= KEY.use;
  return mask;
}

export function createSession(player, obstacles, gunplay, callbacks) {
  const pending = [];
  const frames = [];
  let socket;
  let wanted = false;
  let ready = false;
  let id;
  let seq = 0;
  let remainder = 0;
  let speedScale;
  let latestAt = 0;
  let renderTick = 0;
  let joinTimer;
  let round;
  let custom = false;

  function showCount(count, bots) {
    const label = count + (count === 1 ? ' player' : ' players') +
      (bots ? '   /   ' + bots + (bots === 1 ? ' bot' : ' bots') : '');
    if (mode.textContent !== label) {
      mode.textContent = label;
      status.textContent = label;
    }
  }

  function applyState(packet, self, joined) {
    obstacles.open = packet.openHatches ?? 0;
    const respawn = round?.serial !== packet.round.serial;
    // Planting changes the clock without interrupting held movement controls.
    const changed = joined || respawn || self.alive !== player.alive ||
      playable(round?.phase) !== playable(packet.round.phase);
    if (respawn || player.alive !== self.alive || player.watching !== packet.watching) {
      frames.length = 0;
      renderTick = 0;
    }
    if (changed) {
      callbacks.clearKeys();
      remainder = 0;
      gunplay.setActive(ready && self.alive);
    }
    if (changed || player.weapon !== self.weapon ||
        Object.keys(packet.slots).some(key => packet.slots[key] !== player.slots?.[key])) {
      speedScale = gunplay.equip(self.weapon, packet.slots);
    }
    round = packet.round;
    if (!joined && !respawn && ready && self.alive && playable(round.phase)) {
      reconcile(player, self, pending, obstacles, speedScale);
    } else {
      pending.length = 0;
      Object.assign(player, self);
    }
    const { health, slots, money, paid, reward, participating, useTicks } = packet;
    Object.assign(player, { health, slots, money, paid, reward, participating, useTicks, watching: packet.watching });
    gunplay.synchronize(packet, pending);
    callbacks.feedback(packet, self, ready);
  }

  function receive(event) {
    const packet = JSON.parse(event.data);
    if (packet.type === 'soloEnd') {
      leave();
      callbacks.soloEnd();
      return;
    }
    if (packet.type === 'roomError') {
      if (!custom) leave();
      callbacks.roomError(packet.message);
      return;
    }
    if (packet.type === 'lobby') {
      clearTimeout(joinTimer);
      custom = true;
      if (round) {
        resetGame();
        callbacks.home();
      }
      callbacks.lobby(packet);
      return;
    }
    if (packet.type === 'joined') {
      clearTimeout(joinTimer);
      if (packet.launch) wanted = true;
      id = packet.self.id;
      seq = packet.self.ack;
      ready = wanted;
      showCount(packet.count, packet.bots);
      applyState(packet, packet.self, true);
      if (packet.launch) callbacks.launch();
      return;
    }
    if (packet.type !== 'state') return;
    const self = packet.players.find(p => p.id === id);
    if (!self) return;
    applyState(packet, self, false);
    showCount(packet.count, packet.bots);
    latestAt = performance.now();
    frames.push(packet);
    if (frames.length > 16) frames.shift();
    if (!wanted && !document.hidden) callbacks.redraw();
  }

  function sendJoin() {
    const first = !round ? { map: callbacks.mapId() } : {};
    socket.send(JSON.stringify({ type: 'join', slots: gunplay.slots, ...first }));
  }

  function resetGame() {
    clearTimeout(joinTimer);
    ready = wanted = false;
    id = undefined;
    round = undefined;
    player.alive = player.health = undefined;
    pending.length = frames.length = 0;
    renderTick = 0;
    status.hidden = true;
    gunplay.setActive(false);
    mode.textContent = 'Shared session';
  }

  function leave() {
    const link = socket;
    socket = null;
    link?.close();
    custom = false;
    resetGame();
  }

  function disconnected(link) {
    if (link !== socket) return;
    const lostRoom = custom;
    leave();
    callbacks.disconnected(lostRoom);
  }

  function connect(request) {
    clearTimeout(joinTimer);
    joinTimer = setTimeout(() => disconnected(socket), 6000);
    if (socket?.readyState === WebSocket.OPEN) {
      sendJoin();
      return;
    }
    if (socket?.readyState === WebSocket.CONNECTING) return;
    status.textContent = 'Connecting';
    const url = new URL(SOCKET_PATH, location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const link = new WebSocket(url);
    socket = link;
    link.onopen = () => {
      if (request && socket === link) {
        send(request.type === 'joinRoom' ? request : { ...request, map: callbacks.mapId() });
      }
      else if (wanted && socket === link) sendJoin();
      else link.close();
    };
    link.onmessage = event => {
      if (link === socket) receive(event);
    };
    link.onclose = () => disconnected(link);
  }

  function play() {
    wanted = true;
    status.hidden = false;
    connect();
  }

  function pause() {
    clearTimeout(joinTimer);
    status.hidden = true;
    if (wanted && !ready && !custom) {
      socket?.close();
      socket = null;
      id = undefined;
      round = undefined;
      player.alive = player.health = undefined;
      pending.length = frames.length = 0;
      renderTick = 0;
      mode.textContent = 'Shared session';
    } else if (wanted && socket?.readyState === WebSocket.OPEN) {
      // A toggle can be followed by Esc before the next animation frame.
      if (ready && player.alive && playable(round.phase)) socket.send(JSON.stringify(command(0)));
      socket.send(JSON.stringify({ type: 'pause' }));
    }
    wanted = ready = false;
  }

  function command(keys) {
    return {
      type: 'input', seq: ++seq, keys, yaw: player.yaw, pitch: player.pitch,
      stance: player.stance, lean: player.leanTarget,
    };
  }

  function update(keys, dt) {
    if (!ready || !player.alive || !playable(round.phase) || socket.readyState !== WebSocket.OPEN) return;
    remainder += dt;
    const mask = keyMask(keys);
    while (remainder >= STEP) {
      remainder -= STEP;
      if (pending.length >= 2 * TICK_RATE) {
        socket.close(4000, 'No acknowledgements');
        return;
      }
      const input = command(mask | gunplay.takeControls());
      socket.send(JSON.stringify(input));
      simulateInput(player, input, obstacles, speedScale);
      gunplay.predict(input);
      pending.push(input);
    }
  }

  function others() {
    if (!frames.length) return [];
    const latest = frames.at(-1).tick;
    const elapsed = (performance.now() - latestAt) * TICK_RATE / 1000;
    const target = Math.min(latest, latest + elapsed - delayTicks);
    renderTick = Math.max(renderTick, target);
    return sampleSnapshots(frames, renderTick, id);
  }

  window.addEventListener('pagehide', () => socket?.close());
  function send(request) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(request));
  }
  return { play, pause, update, others, send, connect, leave, get round() { return round; }, get ready() { return ready; } };
}
