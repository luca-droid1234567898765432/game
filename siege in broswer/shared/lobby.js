import limits from '../data/lobby.json' with { type: 'json' };
import mode from '../data/mode.json' with { type: 'json' };
import bots from '../data/bots.json' with { type: 'json' };

export { limits };
export const sides = ['Attackers', 'Defenders'];
export const fillKeys = ['attackBots', 'defendBots'];
export const difficulties = Object.keys(bots.levels);
export const defaultDifficulty = bots.defaultDifficulty;
export const defaults = {
  attackers: limits.defaultSize, defenders: limits.defaultSize,
  attackBots: 'off', defendBots: 'off',
  roundTarget: mode.roundTarget, roundSeconds: mode.roundSeconds,
  buyPhase: true, startingMoney: mode.startingMoney, friendlyFire: mode.friendlyFire,
};

export const ranges = {
  attackers: [1, limits.maxTeamSize],
  defenders: [1, limits.maxTeamSize],
  roundTarget: [1, limits.maxTarget],
  roundSeconds: [limits.minSeconds, limits.maxSeconds],
  startingMoney: [0, mode.maxMoney],
};

export function validOption(key, value) {
  if (!Object.hasOwn(defaults, key)) return false;
  if (fillKeys.includes(key)) return value === 'off' || difficulties.includes(value);
  if (!Object.hasOwn(ranges, key)) return typeof value === 'boolean';
  const [min, max] = ranges[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

export function filledSizes(settings, humans) {
  return capacities(settings).map((size, i) => settings[fillKeys[i]] === 'off' ? humans[i] : size);
}

export function capacities(settings) {
  return [settings.attackers, settings.defenders];
}

export function validCode(code) {
  return typeof code === 'string' && code.length === limits.codeLength &&
    [...code].every(c => limits.alphabet.includes(c));
}

export function matchRules(settings) {
  const { roundTarget, roundSeconds, buyPhase, startingMoney, friendlyFire } = settings;
  return {
    ...mode, roundTarget, roundSeconds, startingMoney, friendlyFire,
    swapAfter: Math.max(1, roundTarget - 1), buySeconds: buyPhase ? mode.buySeconds : 0,
    custom: true,
  };
}
