import * as THREE from 'three';
import { KEY, RIFLE_ID, STEP } from '../shared/network.js';
import { viewAngles, createWeapon, resolveLoadout, weapons } from '../shared/weapon.js';
import { predictWeapon } from './prediction.js';
import { createWeaponView } from './rifle.js';
import { bindLoadout } from './loadout.js';
import { paint } from './surfaces.js';

function createImpacts(scene, terrain) {
  const texture = paint(128, 128, ctx => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, '#0e1217');
    gradient.addColorStop(0.42, '#131618');
    gradient.addColorStop(0.49, '#d9cdb3');
    gradient.addColorStop(0.56, '#272725ac');
    gradient.addColorStop(1, '#12121200');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
  const geometry = new THREE.PlaneGeometry(0.145, 0.145);
  const material = new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const marks = [];
  const ray = new THREE.Raycaster();
  const front = new THREE.Vector3(0, 0, 1);
  let cursor = 0;

  function mark(hit, origin, direction) {
    // The shared result decides what was struck. Only adjust the cosmetic
    // mark to lie on raised trim or paint in front of that same surface.
    ray.ray.origin.fromArray(origin);
    ray.ray.direction.fromArray(direction);
    ray.near = Math.max(0, hit.distance - 0.3);
    ray.far = hit.distance + 0.01;
    const detail = ray.intersectObjects(terrain.children, true).find(h => h.object.visible && h.object.receiveShadow);
    const normal = detail?.face.normal ?? new THREE.Vector3(...hit.normal);
    if (!marks[cursor]) {
      marks[cursor] = new THREE.Mesh(geometry, material);
      scene.add(marks[cursor]);
    }
    const mesh = marks[cursor];
    mesh.visible = true;
    mesh.position.copy(detail?.point ?? new THREE.Vector3(...hit.point));
    mesh.position.addScaledVector(normal, 0.002);
    mesh.quaternion.setFromUnitVectors(front, normal);
    cursor = (cursor + 1) % 48;
  }
  return { mark, clearMarks() { for (const m of marks) m.visible = false; } };
}

export function createGunplay(scene, canvas, baseFov, terrain) {
  const id = RIFLE_ID;
  const views = new Map();
  function view(weapon) {
    if (!views.has(weapon)) views.set(weapon, createWeaponView(weapons[weapon]));
    return views.get(weapon);
  }
  let preview;
  const shop = bindLoadout(id, weapon => {
    preview ??= new THREE.WebGLRenderer({
      canvas: document.querySelector('#preview'), antialias: true, alpha: true, preserveDrawingBuffer: true,
    });
    view(weapon).renderProfile(preview);
  });
  let equipped = shop.equipped;
  const ammoLabel = document.querySelector('#ammo-label');
  const gun = createWeapon(equipped.stats);
  const { mark, clearMarks } = createImpacts(scene, terrain);
  let hatches = 0;
  const panel = document.querySelector('#ammo');
  const rounds = document.querySelector('#rounds');
  const reserve = document.querySelector('#reserve');
  const fill = document.querySelector('#fill');
  const status = document.querySelector('#reload-state');
  let active = false;
  let held = false;
  let tapped = false;
  let aiming = false;
  let reload = false;
  let drag = null;

  function setActive(on) {
    active = on;
    panel.hidden = !on;
    held = tapped = aiming = reload = false;
    drag = null;
  }

  // When pointer lock is denied, distinguish a left drag to look from a
  // stationary click or hold to fire. A short tap survives between frames.
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('mousedown', event => {
    if (!active) return;
    if (event.button === 2) aiming = true;
    if (event.button !== 0) return;
    if (document.pointerLockElement === canvas) {
      held = tapped = true;
    } else {
      drag = { x: event.clientX, y: event.clientY, age: 0, moved: false };
    }
  });
  document.addEventListener('mouseup', event => {
    if (event.button === 2) aiming = false;
    if (event.button === 0) {
      if (drag && !drag.moved && !held) tapped = true;
      drag = null;
      held = false;
    }
  });
  function dragging(event) {
    if (!drag || !(event.buttons & 1)) return false;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 4) {
      drag.moved = true;
      held = false;
    }
    return drag.moved;
  }

  function showAmmo(stats) {
    const label = gun.reloadLeft ? 'Reloading' : gun.ammo ? '' : gun.reserve ? 'R  Reload' : 'Empty';
    if (status.textContent !== label) status.textContent = label;
    if (rounds.textContent !== String(gun.ammo)) rounds.textContent = gun.ammo;
    if (reserve.textContent !== String(gun.reserve)) reserve.textContent = gun.reserve;
    const amount = gun.reloadLeft ? 1 - gun.reloadLeft / stats.reloadSeconds : gun.ammo / stats.magazine;
    fill.style.transform = 'scaleX(' + amount + ')';
  }

  function takeControls() {
    if (drag && !drag.moved) {
      drag.age += STEP;
      if (drag.age >= 0.16) held = true;
    }
    const mask = (held || tapped ? KEY.fire : 0) | (aiming ? KEY.aim : 0) | (reload ? KEY.reload : 0);
    tapped = reload = false;
    return mask;
  }

  function setCamera(camera, player, roll, spectating) {
    const { yaw, pitch } = viewAngles(player, spectating ? player : gun);
    camera.rotation.set(pitch, yaw, roll, 'YXZ');
    const factor = spectating ? player.zoom : active ? zoom() : 1;
    const fov = 2 * Math.atan(Math.tan(baseFov * Math.PI / 360) / factor) * 180 / Math.PI;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  function zoom() {
    return 1 + (equipped.stats.zoom - 1) * gun.aim;
  }

  return {
    setActive, takeControls, setCamera, dragging, zoom, shop, clearMarks,
    equip(weapon, slots) {
      equipped = resolveLoadout(weapon, slots);
      ammoLabel.textContent = equipped.stats.name + (equipped.stats.automatic ? '   /   Auto' : '   /   Semi');
      return equipped.stats.speedScale;
    },
    predict(input) {
      predictWeapon(gun, equipped.stats, input);
    },
    synchronize(packet, pending) {
      Object.assign(gun, packet.gun);
      for (const input of pending) predictWeapon(gun, equipped.stats, input);
      for (const { hit, origin, direction } of packet.impacts ?? []) mark(hit, origin, direction);
      if (packet.openHatches !== hatches) {
        hatches = packet.openHatches;
        clearMarks();
      }
    },
    requestReload() { reload = true; },
    get slots() { return shop.equipped.slots; },
    draw(renderer, aspect) {
      if (!active) return;
      showAmmo(equipped.stats);
      view(equipped.weapon).draw(renderer, aspect, gun, equipped.stats);
    },
  };
}
