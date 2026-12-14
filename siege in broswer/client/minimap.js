// Fixed orientation. Cache the floor plan and redraw only the live markers.
export function createMinimap(canvas, map) {
  const size = 224;
  const scale = (size - 6) / Math.max(map.floor.width, map.floor.depth);
  const pos = n => size / 2 + n * scale;
  const paper = document.createElement('canvas');
  canvas.width = canvas.height = paper.width = paper.height = size * 2;
  const base = paper.getContext('2d');
  const ctx = canvas.getContext('2d');
  base.scale(2, 2);
  ctx.scale(2, 2);
  base.fillStyle = '#162632ef';
  base.fillRect(0, 0, size, size);
  base.fillStyle = '#a5c9d216';
  for (let i = 0; i <= size; i += 14) {
    base.fillRect(i, 0, 1, size);
    base.fillRect(0, i, size, 1);
  }
  function background(level) {
  for (const { min, max, kind } of map.boxes) {
    if (min[1] >= level + 1.8 || max[1] <= level || ['slab','tread','stairSide'].includes(kind)) continue;
    const x = pos(min[0]), y = pos(min[2]);
    const width = (max[0] - min[0]) * scale, height = (max[2] - min[2]) * scale;
    base.fillStyle = max[1] < level + 1.8 ? '#394f5f' : '#627889';
    base.fillRect(x, y, width, height);
    base.strokeStyle = '#90a9b99c';
    base.lineWidth = 0.85;
    base.strokeRect(x, y, width, height);
  }
  for (const [i, site] of map.sites.entries()) {
    if ((site.y ?? 0) !== level) continue;
    const width = site.size * scale, x = pos(site.x), y = pos(site.z);
    const color = i ? '#5ad9ff' : '#ffac58';
    base.fillStyle = color + '32';
    base.strokeStyle = color;
    base.lineWidth = 1.3;
    base.fillRect(x - width / 2, y - width / 2, width, width);
    base.strokeRect(x - width / 2, y - width / 2, width, width);
    base.textAlign = 'center';
    base.textBaseline = 'middle';
    base.font = '20px Anton, sans-serif';
    base.fillStyle = color;
    base.fillText(site.name, x, y + 1);
  }
  if (level) {
    const [a,b,c,d] = map.void;
    base.fillStyle = '#08131f';
    base.fillRect(pos(a),pos(b),(c-a)*scale,(d-b)*scale);
  }
  for (const { low, high, z0, z1 } of map.ramps ?? []) {
    const x = pos(Math.min(low,high));
    base.fillStyle = '#75e6c7';
    for (let i = 0; i < 6; i++) base.fillRect(x + i * Math.abs(low-high)*scale/6, pos(z0), 1.9, (z1-z0)*scale);
  }
  }
  const plans = [0, ...(map.rise ? [map.rise] : [])].map(level => {
    const sheet = document.createElement('canvas');
    sheet.width = sheet.height = paper.width;
    const copy = sheet.getContext('2d');
    const grid = base.getImageData(0, 0, paper.width, paper.height);
    background(level);
    copy.drawImage(paper, 0, 0);
    base.putImageData(grid, 0, 0);
    return sheet;
  });

  function marker(p, color, focus) {
    ctx.save();
    ctx.translate(pos(p.x), pos(p.z));
    ctx.rotate(-p.yaw);
    if (focus) {
      const cone = ctx.createRadialGradient(0, 0, 0, 0, 0, 52);
      cone.addColorStop(0, '#ffed8b99');
      cone.addColorStop(1, '#ffed8b00');
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 52, -2.38, -0.76);
      ctx.fillStyle = cone;
      ctx.fill();
      ctx.scale(1.4, 1.4);
    }
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.2, 5);
    ctx.lineTo(0, 3.1);
    ctx.lineTo(-5.2, 5);
    ctx.closePath();
    ctx.strokeStyle = '#091620';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  return (player, others, target, round) => {
    ctx.clearRect(0, 0, size, size);
    const focus = target ?? player;
    const upstairs = p => Boolean(map.rise && p.y >= map.rise / 2);
    const upper = upstairs(focus);
    ctx.drawImage(plans[Number(upper)], 0, 0, size, size);
    if (map.rise) {
      const place = map.rooms.find(({ y, rect: [a,b,c,d] }) => Boolean(y) === upper &&
        focus.x >= a && focus.x <= c && focus.z >= b && focus.z <= d);
      const onStairs = focus.y > 0 && focus.y < map.rise;
      const area = onStairs ? 'Stairs' : place?.name ?? (Math.abs(focus.x) >= 30 || Math.abs(focus.z) >= 22 ? 'Yard' : 'Passage');
      ctx.fillStyle = '#f6fbff';
      ctx.font = '700 18px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((upper ? '2F   /   ' : '1F   /   ') + area.toUpperCase(), size / 2, 21);
      ctx.fillStyle = '#ffba6d';
      ctx.fillText('A  1F Kitchen', 57, 215);
      ctx.fillStyle = '#72daff';
      ctx.fillText('B  2F Office', 170, 215);
    }
    for (const p of others) {
      if (p.team === player.team && p.alive && p !== target && upstairs(p) === upper) {
        marker(p, p.team === round.attackTeam ? '#ffb572' : '#62ddff', false);
      }
    }
    if (player.alive || target) marker(target ?? player, '#ffdc46', true);
    if (round.phase === 'planted' && upstairs(round.bomb) === upper) {
      const x = pos(round.bomb.x), y = pos(round.bomb.z);
      ctx.beginPath();
      ctx.arc(x, y, 7.5 + 2.5 * Math.sin(performance.now() * 0.008), 0, 2 * Math.PI);
      ctx.strokeStyle = '#ff5144';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ff4036';
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
    }
  };
}
