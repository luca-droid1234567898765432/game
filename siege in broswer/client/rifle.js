import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint } from './surfaces.js';

const charcoal = '#232c35';
const rubber = '#121a22';
const steel = '#52616c';
const ceramic = '#c8c9bb';
const gold = '#ffb719';

// The VX-7 is an original, stylized prop. Batch its colored pieces together,
// keeping the moving cell and the first-person glove in separate groups.
function assembly(build) {
  const pieces = [];
  function part(color, x, y, z, w, h, d, bevel = 0.004, tilt = 0) {
    const geo = new RoundedBoxGeometry(w, h, d, 1, bevel);
    geo.rotateX(tilt);
    geo.translate(x, y, z);
    const c = new THREE.Color(color);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(geo);
  }
  build(part);
  const material = new THREE.MeshPhongMaterial({
    vertexColors: true, specular: '#333b45', shininess: 34,
  });
  return new THREE.Mesh(mergeGeometries(pieces), material);
}

export function createRifle(name) {
  const model = new THREE.Group();
  model.add(assembly(part => {
    // Floating front shroud, segmented plating, and luminous side accents.
    part(charcoal, 0, 0, -0.305, 0.068, 0.064, 0.36, 0.014);
    part(rubber, 0, 0, -0.455, 0.083, 0.08, 0.09, 0.012);
    part(gold, 0, 0, -0.412, 0.077, 0.074, 0.016);
    part(steel, 0, 0, -0.369, 0.088, 0.078, 0.05);
    part(ceramic, 0, 0, -0.22, 0.098, 0.106, 0.25, 0.012);
    part(rubber, 0, -0.031, -0.202, 0.104, 0.044, 0.219, 0.01);
    for (const side of [-1, 1]) {
      part(charcoal, side * 0.049, 0.023, -0.224, 0.006, 0.029, 0.199);
      for (let i = 0; i < 7; i++) {
        part(i < 2 ? gold : steel, side * 0.052, 0.023, -0.307 + i * 0.027,
          0.004, 0.017, 0.012, 0.002, -0.22);
      }
    }
    // Main housing and the rear frame with its open triangular silhouette.
    part(charcoal, 0, -0.01, 0.05, 0.111, 0.13, 0.32, 0.016);
    part(steel, 0, -0.01, -0.09, 0.118, 0.119, 0.046);
    part(gold, 0, -0.01, -0.071, 0.12, 0.115, 0.012);
    part(ceramic, 0, 0.014, 0.069, 0.119, 0.081, 0.235, 0.012);
    part(rubber, 0, -0.006, 0.194, 0.115, 0.116, 0.045, 0.011);
    part(steel, 0, -0.005, 0.289, 0.075, 0.05, 0.19);
    part(charcoal, 0, 0.018, 0.303, 0.091, 0.045, 0.19, 0.01);
    part(charcoal, 0, -0.078, 0.300, 0.058, 0.036, 0.2, 0.008, 0.46);
    part(rubber, 0, -0.05, 0.405, 0.092, 0.19, 0.044, 0.013);
    part(gold, 0, -0.05, 0.384, 0.089, 0.179, 0.011);
    part(charcoal, 0, -0.131, 0.126, 0.068, 0.16, 0.067, 0.012, 0.27);
    part(rubber, 0, -0.20, 0.146, 0.074, 0.034, 0.076, 0.006, 0.27);
    part(steel, 0, -0.082, -0.012, 0.094, 0.049, 0.115);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        part(i === 0 ? gold : charcoal, side * 0.059, 0.017, 0.117 + 0.019 * i,
          0.006, 0.056, 0.012, 0.002, 0.29);
      }
      for (const z of [-0.045, 0.17]) part(steel, side * 0.059, -0.006, z, 0.008, 0.01, 0.01);
    }
    // Raised bridge and a rectangular opening aligned to the screen center.
    part(rubber, 0, 0.056, -0.074, 0.071, 0.022, 0.487);
    for (let i = 0; i < 18; i++) part(steel, 0, 0.069, -0.301 + i * 0.026, 0.073, 0.009, 0.016, 0.001);
    part(charcoal, 0, 0.081, 0.006, 0.099, 0.03, 0.146);
    part(rubber, 0, 0.096, 0.011, 0.116, 0.023, 0.079);
    for (const side of [-1, 1]) {
      part(charcoal, side * 0.05, 0.144, 0.012, 0.014, 0.1, 0.071, 0.006);
      part(gold, side * 0.05, 0.112, 0.05, 0.009, 0.012, 0.005);
      part(steel, side * 0.059, 0.109, 0.01, 0.022, 0.033, 0.035);
    }
    part(charcoal, 0, 0.189, 0.012, 0.112, 0.015, 0.071, 0.007);
    part(steel, 0, 0.193, 0.008, 0.091, 0.009, 0.052);
    part(gold, 0, 0.01, 0.218, 0.064, 0.007, 0.005);
  }));
  const cell = assembly(part => {
    part(charcoal, 0, -0.149, -0.022, 0.078, 0.128, 0.091, 0.009, -0.12);
    part(rubber, 0, -0.206, -0.028, 0.087, 0.035, 0.105, 0.006, -0.12);
    part(gold, 0, -0.184, -0.027, 0.081, 0.011, 0.097, 0.002, -0.12);
    for (let i = 0; i < 3; i++) part(steel, 0, -0.143, -0.045 + i * 0.02, 0.083, 0.063, 0.008, 0.002, -0.12);
  });
  model.add(cell);
  const logo = paint(384, 144, ctx => {
    ctx.fillStyle = '#252e36';
    ctx.font = '112px Anton, sans-serif';
    ctx.fillText(name, 7, 122);
  });
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.129, 0.048),
    new THREE.MeshBasicMaterial({ map: logo, transparent: true }));
  decal.rotation.y = -Math.PI / 2;
  decal.position.set(-0.060, 0.016, 0.033);
  model.add(decal);
  return { model, cell };
}

// The Echo uses a compact silhouette with a bright cyan cell.
export function createPistol() {
  const model = new THREE.Group();
  model.add(assembly(part => {
    part(rubber, 0, 0.025, -0.072, 0.085, 0.085, 0.32, 0.014);
    part(ceramic, 0, 0.056, -0.066, 0.091, 0.072, 0.305, 0.012);
    part(steel, 0, 0.095, -0.085, 0.067, 0.014, 0.247);
    part('#43ddec', 0, 0.055, -0.186, 0.094, 0.059, 0.012);
    part(charcoal, 0, -0.091, 0.043, 0.078, 0.20, 0.092, 0.013, 0.24);
    part(steel, 0, -0.033, -0.05, 0.049, 0.028, 0.14, 0.01);
    part(rubber, 0, 0.057, 0.092, 0.095, 0.074, 0.025);
    part('#43ddec', 0, 0.055, 0.107, 0.054, 0.012, 0.004);
    for (const side of [-1, 1]) {
      part(rubber, side * 0.032, 0.109, 0.05, 0.017, 0.038, 0.03);
      part('#43ddec', side * 0.032, 0.119, 0.067, 0.01, 0.008, 0.004);
      for (let i = 0; i < 4; i++) {
        part(charcoal, side * 0.046, 0.057, 0.062 - i * 0.021, 0.005, 0.044, 0.01, 0.002, 0.3);
      }
    }
  }));
  const cell = assembly(part => {
    part(steel, 0, -0.185, 0.066, 0.09, 0.047, 0.112, 0.007);
    part('#43ddec', 0, -0.179, 0.066, 0.091, 0.012, 0.113);
  });
  model.add(cell);
  return { model, cell };
}

function sleeve() {
  return assembly(part => {
    part('#394750', -0.130, -0.196, -0.103, 0.131, 0.129, 0.392, 0.038, 0.67);
    part(rubber, -0.107, -0.119, -0.199, 0.123, 0.12, 0.072, 0.02, 0.67);
    part(steel, -0.107, -0.137, -0.179, 0.127, 0.121, 0.013, 0.004, 0.67);
    part(charcoal, -0.063, -0.068, -0.243, 0.122, 0.10, 0.125, 0.038, 0.35);
    for (let i = 0; i < 4; i++) {
      part(rubber, -0.063, -0.032, -0.287 + i * 0.03, 0.05, 0.07, 0.028, 0.012, 0.2);
    }
    part('#36434a', -0.082, -0.01, -0.209, 0.049, 0.047, 0.11, 0.02, 0.23);
  });
}

function studio() {
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight('#fff4d9', 2.6);
  key.position.set(-4, 7, 2);
  const rim = new THREE.DirectionalLight('#c5e7ff', 3.7);
  rim.position.set(2, 4, -5);
  scene.add(key, rim, new THREE.HemisphereLight('#e6f5ff', '#a3a7bd', 1.55));
  return scene;
}

export function createWeaponView(stats) {
  const compact = !stats.automatic;
  const { model, cell } = compact ? createPistol() : createRifle(stats.name);
  const preview = model.clone();
  const scene = studio();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.015, 4);
  scene.add(model);
  model.add(sleeve());

  const glow = paint(128, 128, ctx => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, '#ffffea');
    gradient.addColorStop(0.2, '#ffdb60');
    gradient.addColorStop(0.48, '#ff972275');
    gradient.addColorStop(1, '#ff8a0000');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glow, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
  }));
  flash.position.set(0, compact ? 0.04 : 0, compact ? -0.25 : -0.51);
  model.add(flash);

  // Render the held model with its own projection so it never intersects walls.
  function draw(renderer, aspect, gun, stats) {
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const hip = 1 - gun.aim;
    const kick = Math.exp(-gun.sinceShot * 22);
    const reload = Math.sin(Math.PI * gun.reloadLeft / stats.reloadSeconds);
    const travel = Math.max(0, 1 - Math.abs(gun.reloadLeft / stats.reloadSeconds - 0.5) * 3);
    cell.position.y = -0.34 * travel;
    model.position.set((compact ? 0.14 : 0.19) * hip - 0.065 * reload,
      -0.145 - (compact ? 0.047 : 0.10) * hip - 0.044 * reload,
      (compact ? -0.44 : -0.535) + 0.04 * kick - 0.07 * reload);
    model.rotation.set(0.085 * hip + kick * 0.045 + reload * 0.15,
      0.205 * hip - 0.22 * reload, -0.045 * hip - 0.86 * reload, 'YXZ');
    flash.visible = gun.sinceShot < 0.075;
    flash.material.opacity = stats.flashScale * kick;
    flash.scale.setScalar(0.32 * stats.flashScale);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(scene, camera);
    renderer.autoClear = true;
  }

  // A single static side view for the loadout menu, using the same geometry.
  function renderProfile(renderer) {
    const stage = studio();
    stage.add(preview);
    const lens = new THREE.OrthographicCamera(-0.52, 0.52, 0.26, -0.26, 0.1, 5);
    lens.position.set(-2, 0.38, 0.36);
    lens.lookAt(0, -0.01, -0.044);
    if (compact) {
      lens.zoom = 1.45;
      lens.updateProjectionMatrix();
    }
    renderer.setSize(1200, 600, false);
    renderer.render(stage, lens);
  }
  return { draw, renderProfile };
}
