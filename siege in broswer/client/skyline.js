import * as THREE from 'three';

const iron = '#39434c';
const gold = '#ffb429';

// All background geometry is either outside the perimeter or above the player.
export function addSkyline({ block, beam }, { buildings, stacks, crane }) {
  for (const [x, z, w, h, d] of buildings) {
    block(x, h / 2, z, w, h, d, '#b3bdc1', 'concrete');
    block(x, h, z, w + 0.5, 0.35, d + 0.5, iron);
    block(x, h - 2.2, z, w + 0.08, 1.65, d + 0.08, '#546574');
    for (let i = -w / 2; i < w / 2; i += 1.2) {
      block(x + i, h - 2.2, z, 0.1, 1.65, d + 0.15, '#bcc6c9');
    }
    block(x + 1, h + 0.8, z, w / 3, 1.6, d / 3, '#80929d');
  }
  for (const [x, z, h] of stacks) {
    beam([x, 0, z], [x, h, z], 1.65, '#dadad1', true);
    for (let i = 0; i < 3; i++) {
      beam([x, h - 3 * i, z], [x, h - 3 * i - 1.5, z], 1.67, '#b84021', true);
    }
    for (const at of [h, h - 3, h - 7]) {
      beam([x, at, z], [x, at + 0.16, z], 1.86, iron, true);
    }
  }

  const { x, z, height: h, length } = crane;
  for (const s of [-1, 1]) {
    const depth = z + s * 0.92;
    for (const offset of [0, 1.35]) block(x + length / 2, h + offset, depth, length, 0.26, 0.23, gold);
    for (let i = 0; i < length; i += 1.5) {
      beam([x + i, h, depth], [x + i + 1.5, h + 1.35, depth], 0.14, gold);
      block(x + i, h + 0.68, depth, 0.15, 1.35, 0.16, gold);
    }
    // The near end of the gantry rests on the roof of B.
    beam([x + 9, h, depth], [x + 6.5, 4.95, 7 + s * 0.8], 0.6, gold);
    beam([x + 10, h, depth], [x + 9.25, 4.95, 7 + s * 0.8], 0.6, gold);
    block(x + 2 + s * 0.23, h - 1.58, z, 0.03, 3, 0.03, iron);
  }
  block(x + length / 2, h, z, length, 0.16, 1.9, iron);
  block(x + 2, h - 0.18, z, 1.8, 0.49, 1.6, '#51575a');
  block(x + 2, h - 3.11, z, 0.68, 0.43, 0.45, gold);
  block(x + 2, h - 3.46, z, 0.14, 0.28, 0.16, iron);

  // Utility lines between roof anchors.
  for (const [a, b] of [
    [[-16, 9, 6], [-2.5, 10.5, -5]],
    [[2, 10.4, -5], [23, 9, -12]],
    [[-18, 7, -18], [23, 9, -12]],
  ]) {
    block(a[0], a[1] - 2, a[2], 0.095, 4.4, 0.095, iron);
    for (const sag of [1.1, 1.55]) {
      let previous = a;
      for (let i = 1; i <= 20; i++) {
        const t = i / 20;
        const p = a.map((v, axis) => v + (b[axis] - v) * t);
        p[1] -= sag * 4 * t * (1 - t);
        beam(previous, p, 0.024, iron);
        previous = p;
      }
    }
  }
}

export function daylight(scene, renderer) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.);
      }`,
    fragmentShader: `
      varying vec3 direction;
      float hash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * .1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
      }
      void main() {
        vec3 ray = normalize(direction);
        float y = max(0., ray.y);
        vec3 sky = mix(vec3(.82,.88,.91), vec3(.063,.29,.62), smoothstep(0., .81, pow(y,.65)));
        vec2 uv = ray.xz / (.09 + y) * 2.1;
        float cloud = 0.;
        float amplitude = .54;
        for (int i=0; i<5; i++) {
          cloud += amplitude * noise(uv);
          uv = uv * 2.12 + 9.8;
          amplitude *= .5;
        }
        sky = mix(sky, vec3(1.,.99,.94), smoothstep(.56,.82,cloud) * .87);
        gl_FragColor = vec4(sky, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = 1;
  scene.add(sky);
  scene.fog = new THREE.FogExp2('#d7e4ef', 0.015);

  const sun = new THREE.DirectionalLight('#ffefd6', 3.55);
  sun.position.set(32, 24, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(3072, 3072);
  Object.assign(sun.shadow.camera, { left: -31, right: 31, top: 31, bottom: -31, near: 1, far: 90 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.022;
  sun.shadow.bias = -0.00013;
  scene.add(sun, new THREE.HemisphereLight('#d4eaff', '#d7cee0', 1.38));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Nothing in the graybox moves, so only bake the shadows once.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  return sun;
}
