import { performance } from 'node:perf_hooks';
import { WebSocket, WebSocketServer } from 'ws';
import map from '../data/maps/foundry.json' with { type: 'json' };
import { SOCKET_PATH, TICK_RATE } from '../shared/network.js';
import { limits } from '../shared/lobby.js';
import { Rooms } from './rooms.js';

const tickMs = 1000 / TICK_RATE;

// Check both client headers against the endpoint on the accepted TCP socket.
// A matching Host/Origin pair alone is not evidence of a local game page.
export function allowedOrigin({ headers, socket }) {
  if (!socket.localAddress || !socket.localPort) return false;
  const address = socket.localAddress.replace(/^::ffff:/, '');
  const names = [address.includes(':') ? '[' + address + ']' : address];
  if (address === '127.0.0.1' || address === '::1') names.push('localhost');
  const scheme = socket.encrypted ? 'https' : 'http';
  return names.some(name => {
    const endpoint = new URL(scheme + '://' + name + ':' + socket.localPort);
    return headers.host === endpoint.host && headers.origin === endpoint.origin;
  });
}

export function bindPeer(peer, rooms) {
  const deadline = setTimeout(reject, 5000);
  let tokens = 120;
  let lobbyTokens = 12;
  let last = performance.now();
  function remove() {
    clearTimeout(deadline);
    rooms.remove(peer);
  }
  function reject() {
    // Detach from simulation immediately, even if the socket takes time to close.
    remove();
    peer.terminate();
  }
  peer.alive = true;
  peer.on('pong', () => { peer.alive = true; });
  peer.on('error', reject);
  peer.on('close', remove);
  peer.on('message', (bytes, binary) => {
    if (peer.readyState !== WebSocket.OPEN) return;
    // A small token bucket bounds decoding work independently of simulation time.
    const now = performance.now();
    tokens = Math.min(120, tokens + (now - last) * 0.09) - 1;
    lobbyTokens = Math.min(12, lobbyTokens + (now - last) * 0.006);
    last = now;
    if (binary || tokens < 0) return reject();
    let data;
    try { data = JSON.parse(bytes.toString()); }
    catch { return reject(); }
    if (['createRoom', 'joinRoom', 'botMatch', 'option', 'assign', 'start'].includes(data?.type) &&
        --lobbyTokens < 0) return reject();
    if (!rooms.receive(peer, data)) return reject();
    if (rooms.membership.has(peer)) clearTimeout(deadline);
  });
}

export function attachGame(http) {
  const rooms = new Rooms(map, (peer, packet) => {
    if (peer.readyState !== WebSocket.OPEN) return;
    if (peer.bufferedAmount > 262144) return peer.terminate();
    if (packet.type !== 'state' || peer.bufferedAmount < 32768) peer.send(JSON.stringify(packet));
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false });

  function upgrade(request, socket, head) {
    if (request.url?.split('?')[0] !== SOCKET_PATH) return; // Leave Vite HMR alone.
    if (!allowedOrigin(request) || wss.clients.size >= limits.maxConnections) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(request, socket, head, peer => wss.emit('connection', peer));
  }
  http.on('upgrade', upgrade);

  wss.on('connection', peer => bindPeer(peer, rooms));

  const heartbeat = setInterval(() => {
    for (const peer of wss.clients) {
      if (!peer.alive) peer.terminate();
      else {
        peer.alive = false;
        peer.ping();
      }
    }
  }, 15000);

  // Network arrival never advances the clock. Cap catch-up after long stalls.
  let previous = performance.now();
  let elapsed = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    elapsed += Math.min(100, now - previous);
    previous = now;
    while (elapsed >= tickMs) {
      elapsed -= tickMs;
      rooms.step();
    }
  }, tickMs / 2);

  function close() {
    clearInterval(timer);
    clearInterval(heartbeat);
    http.off('upgrade', upgrade);
    http.off('close', close);
    for (const peer of wss.clients) peer.terminate();
    wss.close();
  }
  http.once('close', close);
  return close;
}
