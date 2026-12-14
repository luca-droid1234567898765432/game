import * as THREE from 'three';

// Seeded noise keeps the concrete, sky and paint identical on every visit.
export function seeded(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function paint(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Overlay several scales of noise, from individual grains to large stains.
function weather(ctx, width, height, seed, strength) {
  const random = seeded(seed);
  const noise = document.createElement('canvas');
  const brush = noise.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  for (const scale of [1, 4, 20, 80, 160]) {
    noise.width = Math.ceil(width / scale);
    noise.height = Math.ceil(height / scale);
    const pixels = brush.createImageData(noise.width, noise.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const gray = random() * 255;
      pixels.data.set([gray, gray, gray, 255], i);
    }
    brush.putImageData(pixels, 0, 0);
    ctx.globalAlpha = strength * (scale === 1 ? 1 : 0.38);
    ctx.drawImage(noise, 0, 0, width, height);
  }
  ctx.restore();
}

function concrete(ctx, w, h, floor) {
  const rand = seeded(720);
  ctx.fillStyle = floor ? '#a6a49e' : '#d5d2c9';
  ctx.fillRect(0, 0, w, h);
  const panel = w / 2;
  for (let y = 0; y < h; y += panel) {
    for (let x = 0; x < w; x += panel) {
      ctx.fillStyle = 'rgba(66,64,57,' + rand() * 0.09 + ')';
      ctx.fillRect(x, y, panel, panel);
      ctx.fillStyle = floor ? '#666661' : '#a09f97';
      ctx.fillRect(x, y, panel, 2);
      ctx.fillRect(x, y, 2, panel);
      ctx.fillStyle = '#ffffff68';
      ctx.fillRect(x, y + 2, panel, 2);
      ctx.fillRect(x + 2, y, 2, panel);
      if (floor) continue;
      for (const dx of [50, panel - 50]) {
        for (const dy of [55, panel - 55]) {
          for (const offset of [2, 0]) {
            ctx.fillStyle = offset ? '#eae7db' : '#838480';
            ctx.beginPath();
            ctx.arc(x + dx, y + dy + offset, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }
  for (let i = 0; i < 4500; i++) {
    ctx.fillStyle = 'rgba(58,50,44,' + rand() * 0.05 + ')';
    ctx.fillRect(rand() * w, rand() * h, rand() * 7, rand() * (floor ? 8 : 170));
  }
  weather(ctx, w, h, 13, floor ? 0.33 : 0.26);
}

export function createSurfaces() {
  const tiled = (draw) => {
    const map = paint(1024, 1024, draw);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    return map;
  };
  return {
    pavement: tiled((ctx, w, h) => concrete(ctx, w, h, true)),
    concrete: tiled((ctx, w, h) => concrete(ctx, w, h, false)),
    metal: tiled((ctx, w, h) => {
      ctx.fillStyle = '#ededed';
      ctx.fillRect(0, 0, w, h);
      weather(ctx, w, h, 77, 0.20);
    }),
  };
}

export function stencil(label, color, arrow = 0) {
  return paint(768, 512, (ctx, w, h) => {
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '456px Anton, Impact, sans-serif';
    const box = ctx.measureText(label);
    const mid = (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
    ctx.fillText(label, w / 2 - 132 * arrow, h / 2 + mid, arrow ? 425 : 720);
    if (arrow) {
      ctx.save();
      ctx.translate(w / 2 + 185 * arrow, h / 2);
      ctx.scale(arrow, 1);
      ctx.fill(new Path2D('M-154 -31H28L-38 -102H58L161 0L58 102H-38L28 31H-154Z'));
      ctx.restore();
    }
    // Mask the weathering to the glyphs so the wall shows through.
    const mask = ctx.getImageData(0, 0, w, h);
    weather(ctx, w, h, 12, 0.26);
    const ink = ctx.getImageData(0, 0, w, h);
    for (let i = 3; i < ink.data.length; i += 4) ink.data[i] = mask.data[i];
    ctx.putImageData(ink, 0, 0);
    const random = seeded(606);
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 3500; i++) {
      ctx.fillStyle = 'rgba(0,0,0,' + random() * 0.65 + ')';
      ctx.fillRect(random() * w, random() * h, random() * 4, random() * 5);
    }
  });
}
