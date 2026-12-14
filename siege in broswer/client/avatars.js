import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { pose, stances } from '../shared/movement.js';
import { RIFLE_ID } from '../shared/network.js';
import { weapons } from '../shared/weapon.js';
import { createPistol, createRifle } from './rifle.js';
import { paint } from './surfaces.js';

const clamp = v => Math.max(0, Math.min(1, v));
const up = new THREE.Vector3(0, 1, 0);
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const shell = new RoundedBoxGeometry(1, 1, 1, 1, 0.16);
const groundPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const shadowMaterial = new THREE.MeshBasicMaterial({
  transparent: true, depthWrite: false,
  map: paint(64, 64, ctx => {
    const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, '#10131ab0');
    fade.addColorStop(1, '#10131a00');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 64, 64);
  }),
});
const colors = {
  fabric: '#354450', dark: '#151e27', armor: '#505f69', vest: '#e9e5d2',
  stripe: '#ff9621', blue: '#19c4ff', glass: '#163d50', light: '#76dce9',
};
const materials = Object.fromEntries(Object.entries(colors).map(([name, color]) =>
  [name, new THREE.MeshPhongMaterial({ color, shininess: name === 'glass' ? 80 : 8 })]));

function part(parent, color, w, h, d, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(shell, materials[color]);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  parent.add(mesh);
  return mesh;
}

function link(mesh, a, b) {
  const axis = b.clone().sub(a);
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.scale.y = axis.length() + 0.04;
  mesh.quaternion.setFromUnitVectors(up, axis.normalize());
}

function makeAvatar(rifle, stripe) {
  const root = new THREE.Group();
  const head = new THREE.Group();
  const torso = new THREE.Group();
  const gun = rifle.clone();
  gun.scale.setScalar(0.78);
  const shadow = new THREE.Mesh(groundPlane, shadowMaterial);
  root.add(head, torso, gun, shadow);
  part(head, 'dark', 0.30, 0.31, 0.30);
  part(head, 'armor', 0.34, 0.17, 0.36, 0, 0.10, 0);
  part(head, stripe, 0.355, 0.045, 0.37, 0, 0.07, 0);
  part(head, 'glass', 0.31, 0.108, 0.115, 0, -0.005, -0.136);
  part(head, 'light', 0.18, 0.018, 0.01, 0, 0.012, -0.195);
  part(head, 'armor', 0.16, 0.088, 0.075, 0, -0.109, -0.133);
  part(torso, 'fabric', 0.42, 1, 0.286);
  part(torso, 'vest', 0.46, 0.64, 0.33, 0, 0.118, 0);
  part(torso, 'dark', 0.38, 0.47, 0.10, 0, 0.11, 0.16);
  part(torso, stripe, 0.40, 0.16, 0.095, 0, 0.20, 0.17);
  part(torso, stripe, 0.45, 0.16, 0.045, 0, 0.28, -0.16);
  part(torso, 'dark', 0.45, 0.19, 0.32, 0, -0.36, 0);
  const sides = [-1, 1].map(sign => ({
    sign,
    shoulder: part(root, stripe, 0.20, 0.18, 0.22),
    upper: part(root, 'fabric', 0.153, 1, 0.16),
    forearm: part(root, 'armor', 0.134, 1, 0.13),
    glove: part(root, 'dark', 0.13, 0.14, 0.145),
    thigh: part(root, 'fabric', 0.187, 1, 0.20),
    knee: part(root, 'dark', 0.18, 0.18, 0.19),
    shin: part(root, 'armor', 0.153, 1, 0.168),
    boot: part(root, 'dark', 0.174, 0.16, 0.30),
  }));
  let previous;
  let stride = 0;
  let gait = 0;

  function update(player, obstacles, dt) {
    const { x, z, yaw, pitch, height } = player;
    const { eye, roll } = pose(player, obstacles);
    const offset = (eye[0] - x) * Math.cos(yaw) - (eye[2] - z) * Math.sin(yaw);
    const { stand, crouch, prone } = stances;
    const low = clamp((stand.height - height) / (stand.height - crouch.height));
    const flat = clamp((crouch.height - height) / (crouch.height - prone.height));
    const distance = previous ? Math.hypot(x - previous.x, z - previous.z) : 0;
    stride += distance * 6.2;
    gait += (clamp(distance / (dt * 2.4)) - gait) * (1 - Math.exp(-18 * dt));
    previous = player;
    root.position.set(x, player.y, z);
    eye[1] -= player.y;
    root.rotation.y = yaw;
    shadow.scale.set(1.08, 1, 0.85 + 1.6 * flat);
    shadow.position.set(0, 0.009, 0.72 * flat);
    head.position.set(offset, eye[1], 0);
    head.rotation.set(pitch, 0, roll, 'YXZ');

    // Join the pelvis to the neck instead of shrinking a standing model.
    const hip = v(0, 0.92 - 0.40 * low - 0.33 * flat, 0.11 * low + 0.64 * flat);
    const neck = v(offset * 0.88, eye[1] - 0.17 + 0.04 * flat, 0.22 * flat);
    link(torso, hip, neck);
    const shoulder = neck.clone().lerp(hip, 0.17);
    gun.rotation.set(pitch, 0, roll, 'YXZ');
    gun.position.copy(v(-0.07, -0.085 + flat * 0.067, -0.31)
      .applyQuaternion(gun.quaternion).add(shoulder));
    for (const limb of sides) {
      const s = limb.sign;
      const swing = s * Math.sin(stride) * gait;
      const lift = Math.max(0, s * Math.cos(stride)) * gait;
      const foot = v(s * (0.136 + low * 0.067), 0.081 + lift * 0.125,
        s * 0.09 + swing * 0.31 * (1 - 0.6 * low) + flat * 1.53);
      const knee = v(s * (0.12 + 0.105 * low), 0.488 - 0.128 * low - 0.25 * flat + lift * 0.087,
        -0.052 - 0.215 * low + swing * 0.19 + 1.405 * flat);
      limb.boot.position.copy(foot);
      limb.knee.position.copy(knee);
      link(limb.thigh, hip.clone().add(v(0.11 * s, 0, 0)), knee);
      link(limb.shin, knee, foot);
      const joint = shoulder.clone().add(v(0.244 * s, 0.22 * s * Math.sin(roll), 0));
      const elbow = joint.clone().add(v(0.075 * s, -0.273 + 0.19 * flat, -0.10 - 0.09 * flat));
      const hand = v(0.05 * s, -0.065, s < 0 ? 0.12 : -0.17)
        .applyQuaternion(gun.quaternion).add(gun.position);
      limb.shoulder.position.copy(joint);
      limb.glove.position.copy(hand);
      link(limb.upper, joint, elbow);
      link(limb.forearm, elbow, hand);
    }
  }
  return { root, update };
}

// All avatars reuse the same geometry and materials, including the VX-7.
export function createAvatars(scene, obstacles) {
  const visible = new Map();
  let rifle, pistol;
  let lastTime = performance.now();
  return function drawPlayers(others, attackTeam) {
    const now = performance.now();
    const dt = Math.max(0.001, (now - lastTime) / 1000);
    lastTime = now;
    for (const [id, avatar] of visible) {
      if (!others.some(p => p.id === id && p.weapon === avatar.weapon && attackTeam === avatar.attackTeam)) {
        scene.remove(avatar.root);
        visible.delete(id);
      }
    }
    for (const p of others) {
      if (!visible.has(p.id)) {
        const model = p.weapon === RIFLE_ID
          ? (rifle ??= createRifle(weapons[RIFLE_ID].name).model)
          : (pistol ??= createPistol().model);
        const avatar = makeAvatar(model, p.team === attackTeam ? 'stripe' : 'blue');
        avatar.weapon = p.weapon;
        avatar.attackTeam = attackTeam;
        visible.set(p.id, avatar);
        scene.add(avatar.root);
      }
      visible.get(p.id).update(p, obstacles, dt);
    }
  };
}
