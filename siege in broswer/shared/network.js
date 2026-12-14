import { move, toggleStance } from './movement.js';
import { stepWeapon } from './weapon.js';

export const TICK_RATE = 60;
export const STEP = 1 / TICK_RATE;
export const SNAPSHOT_INTERVAL = 2;
export const SOCKET_PATH = '/movement';
export const RIFLE_ID = 'vx7';
export const PISTOL_ID = 'echo';
export const KEY = { W: 1, S: 2, A: 4, D: 8, sprint: 16, fire: 32, aim: 64, reload: 128, use: 256 };
export const MAX_KEYS = Object.values(KEY).reduce((a, b) => a | b, 0);
export const PITCH_LIMIT = Math.PI / 2 - 0.01;

export function wrapAngle(value) {
  return Math.atan2(Math.sin(value), Math.cos(value));
}

// Intent can change between ticks. It cannot advance the simulation clock.
export function setIntent(player, input, obstacles) {
  const { yaw, pitch, stance, lean } = input;
  player.yaw = yaw;
  player.pitch = pitch;
  if (player.stance !== stance) toggleStance(player, stance, obstacles);
  player.leanTarget = lean;
}

// Called once per simulated tick by both authority and predictor.
export function simulateInput(player, input, obstacles, speedScale) {
  setIntent(player, input, obstacles);
  const { keys } = input;
  move(player, {
    forward: Number(Boolean(keys & KEY.W)) - Number(Boolean(keys & KEY.S)),
    right: Number(Boolean(keys & KEY.D)) - Number(Boolean(keys & KEY.A)),
    sprint: Boolean(keys & KEY.sprint) && !(keys & (KEY.aim | KEY.fire)),
  }, STEP, obstacles, speedScale);
}

// Local prediction replays these timers. Only the server resolves shot directions.
export function simulateWeapon(gun, stats, player, keys, random) {
  return stepWeapon(gun, stats, player, {
    fire: Boolean(keys & KEY.fire),
    aim: Boolean(keys & KEY.aim),
    reload: Boolean(keys & KEY.reload),
  }, STEP, random);
}
