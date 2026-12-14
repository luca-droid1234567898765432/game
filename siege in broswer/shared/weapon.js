import weapons from '../data/weapons.json' with { type: 'json' };
import attachments from '../data/attachments.json' with { type: 'json' };

export { attachments, weapons };
const radians = Math.PI / 180;

// Only slot-specific IDs are accepted. No runtime stats come from the menu.
export function resolveLoadout(weaponId, choices = {}) {
  if (!Object.hasOwn(weapons, weaponId)) throw new Error('Unknown weapon');
  const stats = { ...weapons[weaponId] };
  const slots = {};
  let cost = 0;
  for (const [slot, options] of Object.entries(attachments)) {
    const id = choices?.[slot];
    slots[slot] = null;
    if (typeof id !== 'string' || !Object.hasOwn(options, id)) continue;
    slots[slot] = id;
    cost += options[id].cost;
    for (const [key, multiplier] of Object.entries(options[id].scale)) {
      stats[key] *= multiplier;
    }
  }
  stats.damage = Math.round(stats.damage);
  return { weapon: weaponId, stats, slots, cost, price: stats.cost + cost };
}

export function createWeapon(stats) {
  return {
    ammo: stats.magazine, reserve: stats.reserve, reloadLeft: 0, cooldown: 0,
    sinceShot: 1, pattern: 0, kickYaw: 0, kickPitch: 0, aim: 0, triggerHeld: false,
  };
}

export function viewAngles(player, gun) {
  const limit = Math.PI / 2 - 0.01;
  return {
    yaw: player.yaw + gun.kickYaw,
    pitch: Math.max(-limit, Math.min(limit, player.pitch + gun.kickPitch)),
  };
}

function discharge(gun, stats, player, random) {
  // Sample once per discharge, before applying the next step of camera recoil.
  const { yaw, pitch } = viewAngles(player, gun);
  const scatter = stats.spreadDegrees * radians * (1 - gun.aim * (1 - stats.aimSpreadScale));
  const angle = random() * Math.PI * 2;
  const radius = Math.sqrt(random()) * scatter;
  const h = yaw + Math.cos(angle) * radius;
  const v = pitch + Math.sin(angle) * radius;
  const [side, rise] = stats.recoilDegrees[gun.pattern];
  gun.kickYaw += side * radians * stats.recoilScale;
  gun.kickPitch += rise * radians * stats.recoilScale;
  gun.pattern = (gun.pattern + 1) % stats.recoilDegrees.length;
  gun.sinceShot = 0;
  gun.ammo--;
  gun.cooldown = 60 / stats.rpm;
  return [-Math.sin(h) * Math.cos(v), Math.sin(v), -Math.cos(h) * Math.cos(v)];
}

// Divide a tick at cooldown/reload boundaries. This keeps the rate independent
// of refresh rate, and allows a partial magazine to use the last reserve rounds.
export function stepWeapon(gun, stats, player, input, seconds, random = Math.random) {
  const directions = [];
  const pressed = input.fire && !gun.triggerHeld;
  gun.triggerHeld = Boolean(input.fire);
  if (input.reload && !gun.reloadLeft && gun.ammo < stats.magazine && gun.reserve) {
    gun.reloadLeft = stats.reloadSeconds;
  }
  let left = seconds;
  while (left > 1e-9) {
    if (input.fire && (stats.automatic || (pressed && !directions.length)) &&
      gun.ammo && !gun.reloadLeft && !gun.cooldown) {
      directions.push(discharge(gun, stats, player, random));
    }
    const dt = Math.min(left, gun.reloadLeft || gun.cooldown || left);
    const decay = Math.exp(-dt / stats.recoverySeconds);
    gun.kickYaw *= decay;
    gun.kickPitch *= decay;
    gun.sinceShot += dt;
    if (gun.sinceShot >= stats.patternResetSeconds) gun.pattern = 0;
    gun.cooldown = Math.max(0, gun.cooldown - dt);
    if (gun.cooldown < 1e-9) gun.cooldown = 0;
    const zooming = input.aim && !gun.reloadLeft;
    gun.aim = Math.max(0, Math.min(1, gun.aim + (zooming ? dt : -dt) / stats.aimSeconds));
    if (gun.reloadLeft) {
      gun.reloadLeft -= dt;
      if (gun.reloadLeft < 1e-9) {
        gun.reloadLeft = 0;
        const transfer = Math.min(stats.magazine - gun.ammo, gun.reserve);
        gun.ammo += transfer;
        gun.reserve -= transfer;
      }
    }
    left -= dt;
  }
  return directions;
}
