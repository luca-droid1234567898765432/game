import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint, seeded } from './surfaces.js';

const brass = '#dea84d', ink = '#133432', linen = '#f5e7ca', red = '#a73336';
const oak = '#824929', dark = '#37251e';
const random = seeded(74);

function tile(draw) {
  const texture = paint(512, 512, ctx => {
    draw(ctx);
    for (let i = 0; i < 18000; i++) {
      ctx.fillStyle = i % 2 ? '#32180916' : '#ffffff12';
      ctx.fillRect(random() * 512, random() * 512, 2, 2);
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function panel(color) {
  return tile(ctx => {
    const light = ctx.createLinearGradient(0, 0, 0, 330);
    light.addColorStop(0, '#978576');
    light.addColorStop(0.2, '#fbebcd');
    light.addColorStop(1, '#e4cead');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = color;
    ctx.fillRect(0, 328, 512, 184);
    for (const y of [28, 35, 326, 336, 490]) {
      ctx.fillStyle = y === 326 || y === 35 ? brass : '#382117';
      ctx.fillRect(0, y, 512, y === 490 ? 22 : 5);
    }
    for (let x = 0; x < 512; x += 128) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#1613199c';
      ctx.strokeRect(x + 11, 354, 106, 118);
      ctx.strokeStyle = '#f2d5ad52';
      ctx.strokeRect(x + 14, 357, 106, 118);
    }
  });
}

function paving(inside) {
  return tile(ctx => {
    ctx.fillStyle = inside ? '#83664a' : '#726958';
    ctx.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 8; row++) for (let col = -1; col < 8; col++) {
      const x = inside ? col * 64 : col * 128 + row % 2 * 64;
      ctx.fillStyle = inside ? ((col + row) % 2 ? '#dfccb0' : '#eddabe') :
        ['#c4bcae','#b7afa0','#c7bdad','#bcb6aa'][Math.floor(4 * random())];
      ctx.fillRect(x, row * 64, inside ? 63 : 126, 62);
      if (inside) {
        ctx.save();
        ctx.translate(x + 32, row * 64 + 32);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#48625c';
        ctx.fillRect(-7, -7, 14, 14);
        ctx.restore();
      }
    }
  });
}

function wood() {
  return tile(ctx => {
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 16; i++) {
      for (let j = -1; j < 2; j++) {
        const x = j * 256 + (i % 3) * 70;
        ctx.fillStyle = ['#b77848','#b2764f','#9b5c3a','#a96542'][Math.floor(random()*4)];
        ctx.fillRect(x, i*32, 255, 31);
      }
    }
    ctx.fillStyle = '#3a170d27';
    for (let i = 0; i < 3500; i++) ctx.fillRect(random()*512, random()*512, 60*random(), 1);
  });
}

// Texture coordinates are in metres so cut walls and floor slabs line up.
// Merge the static geometry once, leaving only the two hatch panels dynamic.
export function buildBistro(group, map) {
  const textures = {
    outside: paving(false), tile: paving(true), boards: wood(),
    green: panel('#214c43'), claret: panel('#783637'),
  };
  const batches = new Map();
  function batch(g, color, key = 'plain') {
    const { position, normal, uv } = g.attributes;
    const tint = new THREE.Color(color);
    const rgb = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const horizontal = Math.abs(normal.getY(i)) > 0.5;
      if (textures[key]) {
        const u = Math.abs(normal.getX(i)) > 0.5 ? z : x;
        const scale = key === 'green' || key === 'claret' ? 3.2 : 4;
        uv.setXY(i, u / scale, (horizontal ? z : y) / scale);
      }
      const shade = normal.getY(i) < -0.5 ? 0.81 : 1;
      tint.toArray(rgb, i * 3);
      for (let j = 0; j < 3; j++) rgb[i*3+j] *= shade;
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(g);
  }
  function box(x,y,z,w,h,d,color,key,angle = 0) {
    const g = new THREE.BoxGeometry(w,h,d);
    if (angle) g.rotateZ(angle);
    batch(g.translate(x,y,z), color, key);
  }
  function floor(x,y,z,w,d,color,key) {
    batch(new THREE.PlaneGeometry(w,d).rotateX(-Math.PI/2).translate(x,y,z), color, key);
  }
  const signs = new Map();
  function sign(text, x,y,z,w,h,angle, background = ink, color = linen, serif = false) {
    const id = [text,background,color].join('/');
    if (!signs.has(id)) {
      const width = 1024, height = Math.min(1024, Math.round(1024*h/w));
      const texture = paint(width, height, ctx => {
        ctx.fillStyle = background;
        ctx.fillRect(0,0,width,height);
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;
        ctx.strokeRect(13,13,width-26,height-26);
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = serif ? 'bold ' + height*0.7 + 'px Georgia, serif' : height*0.69 + 'px Anton';
        ctx.fillText(text,width/2,height*0.54,width*0.87);
      });
      signs.set(id,new THREE.MeshBasicMaterial({ map: texture }));
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w,h).rotateY(angle).translate(x,y,z), signs.get(id));
    group.add(mesh);
  }
  group.add(new THREE.HemisphereLight('#fff0da', '#ffdfbc', 0.78));
  floor(0,0,0,map.floor.width,map.floor.depth,'white','outside');
  floor(0,0.004,0,60,44,'white','tile');
  const panels = [];
  for (const { min: [a,y,b], max: [c,t,d], kind, index, movementOnly } of map.boxes) {
    if (movementOnly) continue;
    const x = (a+c)/2, z = (b+d)/2, mid = (y+t)/2, w = c-a, h = t-y, depth = d-b;
    const solid = (color,key) => box(x,mid,z,w,h,depth,color,key);
    if (kind === 'hatch') {
      const texture = tile(ctx => {
        ctx.fillStyle = '#1a2527';
        ctx.fillRect(0,0,512,512);
        ctx.strokeStyle = '#ffb73c';
        ctx.lineWidth = 16;
        ctx.setLineDash([38,20]);
        ctx.strokeRect(16,16,480,480);
        ctx.font = '80px Anton';
        ctx.fillStyle = linen;
        ctx.textAlign = 'center';
        ctx.fillText('HATCH',256,287);
      });
      const hatch = new THREE.Mesh(new THREE.BoxGeometry(w,h,depth).translate(x,mid,z),
        new THREE.MeshLambertMaterial({ map: texture }));
      hatch.receiveShadow = true;
      panels[index] = hatch;
      group.add(hatch);
    } else if (kind === 'slab' || kind === 'roof') {
      solid('#f6e9ce');
      if (kind === 'slab') floor(x,t+0.003,z,w,depth,'white','boards');
    } else if (kind === 'tread') {
      solid(ink);
      box(x,t+0.002,z,w,0.008,depth,oak,'boards');
      box(x,t+0.008,z,0.045,0.012,depth,brass);
    } else if (kind === 'guard') {
      const along = w > depth;
      const count = Math.ceil(Math.max(w,depth)/0.44);
      for (let i = 0; i <= count; i++) {
        box(along ? a + i*w/count : x, mid, along ? z : b+i*depth/count,0.055,h,0.055,ink);
      }
      for (const v of [y+0.08,t]) box(x,v,z,w+0.03,0.095,depth+0.03,v===t ? brass : ink);
    } else if (kind === 'cabinet' || kind === 'crate') {
      const crate = kind === 'crate';
      solid(crate ? '#c39769' : '#975636','boards');
      for (const yy of [y+0.08,t-0.1]) box(x,yy,z,w+0.04,0.085,depth+0.04,crate ? '#493d35' : dark);
      box(x,t,z,w+0.06,0.045,depth+0.06,crate ? '#a77446' : '#ffe2b0');
      for (const xx of [a+0.08,c-0.08]) box(xx,mid,z,0.095,h,depth+0.03,crate ? '#554030' : dark);
    } else if (kind === 'garden' || kind === 'fence') {
      solid(kind === 'garden' ? '#506858' : '#496859');
      box(x,t,z,w+0.06,0.1,depth+0.06,linen);
      const count = Math.ceil(Math.max(w,depth)/3);
      for (let i = 0; i <= count; i++) box(w>depth ? a+i*w/count : x,mid,w>depth ? z : b+i*depth/count,0.28,h+0.18,0.28,ink);
    } else if (kind === 'pillar' || kind === 'panel') {
      solid(kind === 'pillar' ? '#895237' : '#daa875','boards');
      for (const yy of [y+0.14,t-0.25]) box(x,yy,z,w+0.05,0.16,depth+0.05,brass);
    } else {
      solid('white',y >= map.rise ? 'claret' : 'green');
      if (kind === 'sill') box(x,t,z,w+0.07,0.045,depth+0.07,oak);
      if (kind === 'header') box(x,y,z,w+0.065,0.065,depth+0.065,dark);
    }
  }
  for (const { low, high, z0, z1, rise } of map.ramps) {
    for (const z of [z0,z1]) {
      for (let i = 0; i <= 12; i++) box(low+(high-low)*i/12, rise*i/12+0.49,z,0.06,1.14,0.06,ink);
      box((low+high)/2,rise/2+1.04,z,Math.hypot(high-low,rise),0.095,0.1,brass,undefined,Math.atan(rise/(high-low)));
    }
  }

  // A square floor inset and a high-contrast wall plaque mark each site.
  for (const { x,y,z,name,size } of map.sites) {
    const color = name === 'A' ? '#ff9623' : '#22c4ed';
    for (const side of [-1,1]) {
      floor(x+side*size/2,y+0.015,z,0.13,size,color,'lit');
      floor(x,y+0.015,z+side*size/2,size,0.13,color,'lit');
    }
    floor(x,y+0.012,z,2.1,2.1,color,'lit');
    const a = name === 'A';
    sign(a ? 'A   /   KITCHEN' : 'B   /   OFFICE',a ? 2 : 28.97,y+1.65,a ? -20.97 : -4.5,3.55,0.95,a ? 0 : -Math.PI/2,ink,color);
    sign(name,x,y+0.026,z,1.9,1.9,0,ink,color);
    group.children.at(-1).geometry.translate(-x,-y-0.026,-z).rotateX(-Math.PI/2).translate(x,y+0.026,z);
  }

  // Exterior cornice and striped canvas awnings. The entrance faces west.
  const west = -Math.PI/2;
  for (const y of [3.15,6.37]) {
    for (const side of [-1,1]) {
      box(30*side,y,0,0.38,0.2,44.4,linen);
      box(0,y,22*side,60,0.2,0.38,linen);
    }
  }
  box(0,6.53,0,60.4,0.2,44.4,ink);
  for (const { min: [a,y,b], max: [c,,d], kind } of map.boxes) {
    if (kind !== 'sill' || !(a === -30 || c === 30 || b === -22 || d === 22)) continue;
    const across = b === -22 || d === 22;
    const x = across ? (a+c)/2 : a === -30 ? -30 : 30;
    const z = across ? b === -22 ? -22 : 22 : (b+d)/2;
    const width = (across ? c-a : d-b) + 0.34;
    for (const edge of [-1,1]) {
      box(x+(across ? edge*width/2 : 0),y+1.51,z+(across ? 0 : edge*width/2),0.18,1.58,0.18,ink);
    }
    for (let i=0; i<11; i++) {
      const off = width*(i-5)/11;
      box(x+(across ? off : Math.sign(x)*0.3),y+2.27,z+(across ? Math.sign(z)*0.3 : off),
        across ? width/11 : 0.78,0.22,across ? 0.78 : width/11,i%2 ? linen : red);
    }
  }
  box(-30.18,3.79,-1,0.38,1.14,8,ink);
  sign('B I S T R O',-30.39,3.79,-1,7.8,1.04,west,ink,'#ffe4a4',true);
  for (let i = -10; i<=10; i++) {
    const z = -1+i*0.36;
    const color = i%2 ? linen : red;
    box(-30.94,2.84,z,2.1,0.09,0.36,color,undefined,0.24);
    box(-31.95,2.51,z,0.08,0.22,0.36,color);
    if (i%2) box(-31.89,2.39,z,0.07,0.07,0.07,'#fff1bf','lit');
  }
  for (const z of [-3.6,1.6]) {
    box(-30.16,1.72,z,0.28,0.85,0.38,ink);
    box(-30.32,1.74,z,0.18,0.56,0.27,'#ffe39c','lit');
    box(-30.33,1.74,z,0.2,0.57,0.03,brass);
  }
  for (const z of [-6,4]) {
    sign('MENU',-30.05,1.65,z,1.5,0.62,west,ink,linen,true);
    box(-30.045,0.96,z,0.06,0.95,1.5,ink);
    for (let i=0;i<7;i++) box(-30.081,0.64+0.102*i,z,0.008,0.021,0.6+0.6*random(),linen);
  }
  floor(-30.9,0.012,-1,4.2,3.85,'#903330');
  for (const z of [-2.73,0.73]) floor(-30.9,0.016,z,4.2,0.055,brass);
  // Flat door signs are on solid portions of wall, outside the openings.
  sign('A   KITCHEN    ↑',-19.03,1.78,-4.4,2.35,0.65,west,ink,'#ffb54e');
  sign('B   UPSTAIRS   →',-19.03,1.78,4.5,2.5,0.65,west,ink,'#79e1ff');
  sign('B    2F    →',-8.98,1.67,4,1.74,0.72,west,ink,'#79e1ff');
  sign('B    OFFICE',5-0.04,4.95,3.8,2.5,0.78,west,ink,'#79e1ff');
  sign('A    KITCHEN',-1.04,1.66,-13,2.8,0.72,west,ink,'#ffb54e');
  sign('B    OFFICE',17-0.04,4.95,-3.9,2.55,0.72,west,ink,'#79e1ff');
  // Ceiling fixtures and pendant globes over the double-height dining room.
  for (const { rect:[a,b,c,d], y, name } of map.rooms) {
    if (name === 'Dining' || name === 'Mezzanine' || name.includes('Back')) continue;
    for (const side of [-1,1]) {
      const x = (a+c)/2 + side*(c-a)*0.23, z = (b+d)/2;
      box(x,y+2.975,z,2.2,0.1,0.56,ink);
      box(x,y+2.915,z,2.07,0.04,0.44,'#ffefc0','lit');
    }
  }
  for (const x of [-11,-6,-1]) for (const z of [-2.9,2.9]) {
    box(x,5.59,z,0.035,1.42,0.035,brass);
    box(x,4.92,z,0.8,0.15,0.8,ink);
    box(x,4.73,z,0.65,0.29,0.65,'#ffe8a1','lit');
    box(x,4.55,z,0.7,0.055,0.7,brass);
  }

  // Distant buildings and trees surround the accessible yard.
  for (let i=0; i<40; i++) {
    const side = i%2 ? 1 : -1, across = i%4<2;
    const x = across ? (i%10 - 5)*12 : side*62;
    const z = across ? side*50 : (i%10 - 5)*10;
    const h = 7 + random()*12;
    box(x,h/2,z,10,h,9,['#cbb9a8','#e5cba0','#d6d0bf'][i%3]);
    box(x,h,z,10.3,1.2,9.3,'#47525d');
    for (let f=3; f<h-0.8; f+=3.1) for (const off of [-3,0,3]) {
      box(x+(across ? off : -side*5),f,z+(across ? -side*4.5 : off),across ? 1.35 : 0.12,1.9,across ? 0.12 : 1.35,'#5c747d');
    }
    const tx = across ? x+4 : side*49, tz = across ? side*37 : z+2;
    box(tx,2.3,tz,0.45,4.6,0.45,dark);
    for (let j=0;j<4;j++) {
      const g = new THREE.SphereGeometry(1.9+random(),8,6);
      batch(g.translate(tx+random()*3-1.5,4.5+random()*2,tz+random()*3-1.5),j%2 ? '#627c40' : '#40633d');
    }
  }
  for (const [key, geometries] of batches) {
    const material = key === 'lit' ? new THREE.MeshBasicMaterial({vertexColors:true}) :
      new THREE.MeshLambertMaterial({ map: textures[key] ?? null, vertexColors:true });
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = mesh.receiveShadow = key !== 'lit';
    group.add(mesh);
    for (const g of geometries) g.dispose();
  }
  return mask => panels.forEach((mesh, i) => { mesh.visible = !(mask & (1 << i)); });
}
