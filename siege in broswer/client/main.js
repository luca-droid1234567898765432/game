import './style.css';
import * as THREE from 'three';
import foundry from '../data/maps/foundry.json' with { type: 'json' };
import { bistro } from '../shared/bistro.js';
import { buildBistro } from './bistro.js';
import mode from '../data/mode.json' with { type: 'json' };
import {
  createPlayer, movementObstacles, pose, toggleLean, toggleStance,
} from '../shared/movement.js';
import { buildFoundry } from './foundry.js';
import { daylight } from './skyline.js';
import { createGunplay } from './gunplay.js';
import { PITCH_LIMIT, wrapAngle } from '../shared/network.js';
import { createSession } from './session.js';
import { createAvatars } from './avatars.js';
import { createStatus } from './status.js';
import { createRoundDisplay } from './round-display.js';
import { playable } from '../shared/rounds.js';
import { createLobby } from './lobby.js';
import { createFeedback } from './feedback.js';

const canvas = document.querySelector('#world');
const menu = document.querySelector('#entry');
const button = document.querySelector('#enter');
const notice = document.querySelector('#notice');
const reticle = document.querySelector('#reticle');
const dragHelp = document.querySelector('#drag-help');
const posture = document.querySelector('#posture');
const maps = { foundry, bistro };
const selector = document.querySelector('#maps');
let map = new URL(location.href).searchParams.get('map') === 'bistro' ? bistro : foundry;
const homeLabel = 'Plant & defuse   /   First to ' + mode.roundTarget;
document.querySelector('#label').textContent = homeLabel;
const dragText = dragHelp.textContent;

function message(text) {
  notice.textContent = text;
  notice.hidden = !text;
}

function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, 1, 0.04, 160);
  const player = createPlayer({ ...map.spawns[0], pitch: 0.075 });
  const obstacles = movementObstacles(map.boxes, map);
  const keys = new Set();
  let active = false;
  let captureClick = false;
  let previous = 0;
  let nextFrame;

  const sun = daylight(scene, renderer);
  const terrain = new THREE.Group();
  scene.add(terrain);
  const cache = new Map();
  const gunplay = createGunplay(scene, canvas, camera.fov, terrain);
  const status = createStatus();
  const roundDisplay = createRoundDisplay(scene);
  const feedback = createFeedback();
  const drawPlayers = createAvatars(scene, obstacles);
  const session = createSession(player, obstacles, gunplay, {
    mapId: () => map.name.toLowerCase(),
    redraw: () => render(),
    feedback: feedback.packet,
    clearKeys: () => keys.clear(),
    home,
    lobby(packet) {
      if (map !== maps[packet.map]) selectMap(packet.map);
      lobby.update(packet);
    },
    roomError: reason => lobby.error(reason),
    soloEnd() {
      home();
      lobby.finished();
    },
    launch() {
      lobby.launch();
      play(true);
      if (document.hidden) pause();
    },
    disconnected(lostRoom) {
      home();
      const warning = lostRoom ? 'Room connection lost. Rejoin with a room code.' : 'Session unavailable. Try again.';
      if (!lobby.disconnected(warning)) message(warning);
    },
  });
  const lobby = createLobby(session);

  function selectMap(id) {
    map = maps[id];
    const url = new URL(location.href);
    url.searchParams.set('map', id);
    if (location.href !== url.href) history.replaceState(null, '', url);
    for (const option of selector.children) option.setAttribute('aria-pressed', option.dataset.map === id);
    document.title = 'Breakline — ' + map.name;
    document.querySelector('#map-name').textContent = document.querySelector('#lobby-map').textContent = map.name;
    if (!cache.has(map)) {
      const group = new THREE.Group();
      const hatches = (map === bistro ? buildBistro : buildFoundry)(group, map);
      cache.set(map, { group, hatches });
    }
    terrain.clear().add(cache.get(map).group);
    const walls = movementObstacles(map.boxes, map);
    obstacles.length = 0;
    Object.assign(obstacles, walls);
    feedback.setMap(map);
    gunplay.clearMarks();
    const wide = map === bistro;
    const radius = wide ? 52 : 31;
    if (wide) sun.position.set(-55, 65, -34);
    else sun.position.set(32, 24, 20);
    Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, far: wide ? 160 : 90 });
    sun.shadow.camera.updateProjectionMatrix();
    scene.fog.density = wide ? 0.009 : 0.015;
    renderer.shadowMap.needsUpdate = true;
    home();
  }
  selector.addEventListener('click', event => {
    const id = event.target.dataset.map;
    if (id && !session.round && !lobby.open && map !== maps[id]) selectMap(id);
  });

  function home() {
    active = captureClick = false;
    cancelAnimationFrame(nextFrame);
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    document.querySelector('#loadout').close();
    menu.hidden = false;
    keys.clear();
    dragHelp.hidden = true;
    message('');
    Object.assign(player, createPlayer({ ...map.spawns[0], pitch: 0.075 }));
    obstacles.open = 0;
    document.querySelector('#label').textContent = homeLabel;
    button.querySelector('span').textContent = 'Enter map';
    render();
  }
  document.querySelector('#leave-game').addEventListener('click', () => {
    session.leave();
    lobby.reset();
    home();
  });
  function buy(order) {
    session.send(order);
    button.click();
  }

  function showPosture() {
    const labels = [];
    if (player.sprinting) labels.push('Sprint');
    if (player.stance !== 'stand') labels.push(player.stance);
    if (player.leanTarget) labels.push(player.leanTarget < 0 ? 'Lean left' : 'Lean right');
    const label = labels.join('  /  ');
    if (posture.textContent !== label) posture.textContent = label;
    const hidden = !active || !session.ready || !player.alive || !label;
    if (posture.hidden !== hidden) posture.hidden = hidden;
  }

  function render() {
    const others = session.others();
    const round = session.round;
    const playing = active && session.ready;
    selector.hidden = Boolean(round);
    cache.get(map).hatches?.(obstacles.open);
    document.querySelector('#open-room').hidden = Boolean(round);
    document.querySelector('#open-bots').hidden = Boolean(round);
    document.querySelector('#leave-game').hidden = !round;
    const target = status.update(player, others, playing, round);
    feedback.draw(player, others, target, round, playing);
    roundDisplay(player, round, playing, map);
    gunplay.shop.update(player, round, buy);
    drawPlayers(target ? others.filter(p => p !== target) : others, round?.attackTeam);
    const observer = target ?? player;
    const { eye, roll } = pose(observer, obstacles);
    reticle.hidden = !playing || !player.alive || !playable(round.phase);
    if (captureClick) dragHelp.hidden = !playing;
    if (player.alive === false || (round && !playable(round.phase))) dragHelp.hidden = true;
    camera.position.fromArray(eye);
    gunplay.setCamera(camera, observer, roll, Boolean(target));
    showPosture();
    renderer.render(scene, camera);
    gunplay.draw(renderer, camera.aspect);
  }

  function resize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    render();
  }

  function frame(time) {
    if (!active) return;
    const dt = Math.max(0, Math.min(0.1, (time - previous) / 1000));
    previous = time;
    session.update(keys, dt);
    render();
    nextFrame = requestAnimationFrame(frame);
  }

  function play(launch = false) {
    dragHelp.hidden = document.pointerLockElement === canvas;
    if (active) return;
    message('');
    captureClick = launch;
    dragHelp.textContent = launch ? 'Click to capture mouse' : dragText;
    if (!launch) session.play();
    else document.querySelector('#connection').hidden = false;
    active = true;
    keys.clear();
    menu.hidden = true;
    previous = performance.now();
    nextFrame = requestAnimationFrame(frame);
  }

  function pause() {
    if (!active) return;
    captureClick = false;
    session.pause();
    cancelAnimationFrame(nextFrame);
    active = false;
    gunplay.setActive(false);
    keys.clear();
    menu.hidden = false;
    reticle.hidden = true;
    posture.hidden = true;
    dragHelp.hidden = true;
    document.querySelector('#label').textContent = 'Paused';
    button.querySelector('span').textContent = 'Resume';
    render();
  }

  // Embedded browsers may reject pointer lock. Keep the map usable there
  // with click-and-drag look. Resume always retries native capture.
  button.addEventListener('click', async () => {
    if (player.alive === false) return play();
    try {
      await canvas.requestPointerLock();
    } catch {
      play();
    }
  });
  // A match can start by server notification, outside a local user gesture.
  // Reserve the first click for pointer capture instead of firing a shot.
  canvas.addEventListener('mousedown', async event => {
    if (!captureClick || event.button !== 0) return;
    event.stopImmediatePropagation();
    captureClick = false;
    dragHelp.textContent = dragText;
    try { await canvas.requestPointerLock(); }
    catch { dragHelp.hidden = !active; }
  }, true);
  document.addEventListener('pointerlockerror', () => { if (menu.hidden || !lobby.open) play(); });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) play();
    else pause();
  });
  document.addEventListener('mousemove', (event) => {
    if (!active || !session.ready || !player.alive || !playable(session.round.phase)) return;
    if (document.pointerLockElement !== canvas && !gunplay.dragging(event)) return;
    dragHelp.hidden = true;
    const sensitivity = 0.002 / gunplay.zoom();
    player.yaw = wrapAngle(player.yaw - event.movementX * sensitivity);
    player.pitch = THREE.MathUtils.clamp(player.pitch - event.movementY * sensitivity, -PITCH_LIMIT, PITCH_LIMIT);
  });
  window.addEventListener('keydown', (event) => {
    if (active && event.code === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat && session.ready) feedback.scoreboard(true);
      return;
    }
    if (!active || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyM') return feedback.toggleSound();
    if (event.code === 'Escape') {
      if (!document.pointerLockElement) pause();
      return;
    }
    if (!session.ready) return;
    if (event.code === 'KeyB' && session.round.phase === 'buy') {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      pause();
      document.querySelector('#customize').click();
      return;
    }
    if (!playable(session.round.phase)) return;
    if (!player.alive) {
      if (event.code === 'ArrowLeft') session.send({ type: 'spectate', step: -1 });
      if (event.code === 'ArrowRight') session.send({ type: 'spectate', step: 1 });
      return;
    }
    switch (event.code) {
      case 'KeyC': toggleStance(player, 'crouch', obstacles); break;
      case 'KeyZ': toggleStance(player, 'prone', obstacles); break;
      case 'KeyQ': toggleLean(player, -1); break;
      case 'KeyE': toggleLean(player, 1); break;
      case 'KeyR': gunplay.requestReload(); break;
      default: keys.add(event.code);
    }
  });
  window.addEventListener('keyup', (event) => {
    if (event.code === 'Tab') feedback.scoreboard(false);
    keys.delete(event.code);
  });
  window.addEventListener('blur', () => {
    keys.clear();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    if (active) pause();
  });
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && active) pause();
    else if (!document.hidden && !active) render();
  });
  selectMap(map.name.toLowerCase());
  resize();
  button.querySelector('span').textContent = 'Enter map';
  button.disabled = false;
}

// The painted signs use the same local type as the menu.
document.fonts.load('48px Anton').then(start).catch(error => {
  console.error(error);
  button.querySelector('span').textContent = 'Unavailable';
  message('The map could not load. Use a desktop browser with WebGL 2 enabled and refresh.');
});
