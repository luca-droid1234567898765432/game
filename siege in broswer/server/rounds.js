import { KEY, PISTOL_ID, RIFLE_ID, TICK_RATE } from '../shared/network.js';
import { createWeapon, resolveLoadout } from '../shared/weapon.js';
import { createPlayer } from '../shared/movement.js';
import { interaction, sideOf } from '../shared/rounds.js';

const ticks = seconds => Math.round(seconds * TICK_RATE);

function clearControls(s) {
  s.queue.length = 0;
  s.ack = s.received;
  s.useTicks = 0;
  s.useGap = 0;
  s.player.sprinting = false;
}

function equip(s, loadout) {
  s.loadout = loadout;
  s.gun = createWeapon(loadout.stats);
}

function resetStats(s) {
  s.kills = s.deaths = s.objectives = 0;
}

// Team identity and score stay fixed when the two sides change at halftime.
export class Rounds {
  constructor(map, rules) {
    this.map = map;
    this.rules = rules;
    this.serial = 0;
    this.reset();
  }

  reset() {
    this.phase = 'warmup';
    this.left = this.number = this.attackTeam = 0;
    this.scores = [0, 0];
    this.losses = [0, 0];
    this.bomb = this.result = null;
    this.serial++;
  }

  snapshot() {
    return {
      phase: this.phase, seconds: Math.ceil(this.left / TICK_RATE), serial: this.serial,
      number: this.number, attackTeam: this.attackTeam, scores: [...this.scores],
      bomb: this.bomb, result: this.result,
      target: this.rules.roundTarget, swapAfter: this.rules.swapAfter, custom: Boolean(this.rules.custom),
    };
  }

  canStart(players) {
    return players.length >= this.rules.minPlayers && players.some(p => p.team !== players[0].team);
  }

  admit(s, others) {
    resetStats(s);
    const count = others.filter(p => p.team === 0).length;
    s.team = count <= others.length - count ? 0 : 1;
    s.money = this.rules.startingMoney;
    s.paid = s.reward = s.useTicks = s.useGap = 0;
    s.participating = this.phase === 'warmup' || this.phase === 'buy';
    if (this.phase === 'warmup') return;
    equip(s, resolveLoadout(PISTOL_ID));
    if (!s.participating) {
      s.health = 0;
      return;
    }
    const taken = new Set(others.map(p => p.spawn));
    this.spawn(s, taken);
  }

  spawn(s, taken) {
    const indices = this.map.teamSpawns[sideOf(this, s.team)];
    s.spawn = indices.find(index => !taken.has(index));
    taken.add(s.spawn);
    s.player = createPlayer({ pitch: 0, ...this.map.spawns[s.spawn] });
    s.health = this.rules.startingHealth;
    s.participating = true;
    s.watching = undefined;
    s.paid = s.reward = 0;
    equip(s, resolveLoadout(PISTOL_ID));
    clearControls(s);
  }

  begin(players) {
    if (!this.canStart(players)) {
      this.reset();
      for (const [index, s] of players.entries()) {
        resetStats(s);
        s.spawn = index;
        s.player = createPlayer({ pitch: 0, ...this.map.spawns[index] });
        s.health = this.rules.startingHealth;
        s.money = this.rules.startingMoney;
        s.paid = s.reward = 0;
        s.participating = true;
        equip(s, s.practice);
        clearControls(s);
      }
      return;
    }
    this.serial++;
    this.number++;
    this.attackTeam = Number(this.number > this.rules.swapAfter);
    this.phase = this.rules.buySeconds ? 'buy' : 'live';
    this.left = ticks(this.rules.buySeconds || this.rules.roundSeconds);
    this.bomb = this.result = null;
    const taken = new Set();
    for (const s of players) {
      if (this.number === 1) resetStats(s);
      this.spawn(s, taken);
      if (!this.rules.buySeconds) equip(s, resolveLoadout(RIFLE_ID));
    }
  }

  buy(s, request) {
    if (this.phase !== 'buy' || this.serial !== request.serial || !s.health || !s.participating) return;
    const choice = resolveLoadout(request.weapon, request.slots);
    // Replace the entire order against this round's original budget. Never
    // credit items from an earlier round, or trust a quoted cost.
    const budget = s.money + s.paid;
    if (choice.price > budget) return;
    s.money = budget - choice.price;
    s.paid = choice.price;
    equip(s, choice);
  }

  credit(s, amount) {
    const increase = Math.min(this.rules.maxMoney - s.money, amount);
    s.money += increase;
    s.reward += increase;
  }

  kill(shooter, victim) {
    if (this.phase === 'warmup') return;
    victim.deaths++;
    if (shooter.team !== victim.team) {
      shooter.kills++;
      this.credit(shooter, this.rules.rewards.kill);
    }
  }

  finish(players, winner, reason) {
    this.scores[winner]++;
    const loser = 1 - winner;
    const pay = this.rules.rewards;
    const bonus = Math.min(pay.lossCap, pay.loss + pay.lossStep * this.losses[loser]);
    this.losses[loser]++;
    this.losses[winner] = 0;
    for (const s of players) {
      clearControls(s);
      // The result screen freezes gameplay. Settle the final shot and any
      // in-progress animations while preserving the visible ammo counts.
      const { ammo, reserve } = s.gun;
      s.gun = { ...createWeapon(s.loadout.stats), ammo, reserve };
      if (s.participating) this.credit(s, s.team === winner ? pay.win : bonus);
    }
    this.result = { winner, reason };
    const won = this.scores[winner] >= this.rules.roundTarget;
    this.phase = won ? 'match' : 'result';
    this.left = ticks(won ? this.rules.matchResultSeconds : this.rules.resultSeconds);
  }

  objective(players) {
    for (const s of players) {
      if (!s.health || !s.active || !s.participating) {
        s.useTicks = 0;
        continue;
      }
      // Tolerate short packet gaps but never grant progress for absent input.
      if (s.keys === undefined) {
        if (++s.useGap > ticks(0.25)) s.useTicks = 0;
        continue;
      }
      s.useGap = 0;
      const action = s.keys === KEY.use && !s.gun.reloadLeft &&
        interaction(this, { ...s.player, team: s.team }, this.map, this.rules);
      if (!action) {
        s.useTicks = 0;
        continue;
      }
      if (++s.useTicks < ticks(this.rules[action.action + 'Seconds'])) continue;
      s.objectives++;
      this.credit(s, this.rules.rewards[action.action]);
      for (const p of players) p.useTicks = 0;
      if (action.action === 'defuse') this.finish(players, s.team, 'Bomb defused');
      else {
        this.phase = 'planted';
        this.bomb = { x: s.player.x, z: s.player.z, site: action.site };
        if (this.map.rise) this.bomb.y = s.player.y;
        this.left = ticks(this.rules.bombSeconds);
      }
      return true;
    }
  }

  step(players) {
    if (this.phase === 'warmup') {
      if (this.canStart(players)) this.begin(players);
      return;
    }
    if (this.phase === 'buy' && !this.canStart(players)) return this.begin(players);
    if (this.phase === 'buy' || this.phase === 'match' || this.phase === 'result') {
      if (--this.left > 0) return;
      if (this.phase === 'buy') {
        this.phase = 'live';
        this.left = ticks(this.rules.roundSeconds);
        return;
      }
      if (this.phase === 'match') {
        this.reset();
        for (const s of players) s.money = this.rules.startingMoney;
      }
      return this.begin(players);
    }

    const attack = this.attackTeam, defend = 1 - attack;
    const alive = team => players.some(s => s.team === team && s.health > 0);
    if (!this.bomb && !alive(attack)) return this.finish(players, defend, 'Attackers eliminated');
    if (!alive(defend)) return this.finish(players, attack, 'Defenders eliminated');
    if (this.objective(players)) return;
    if (--this.left <= 0) {
      if (this.bomb) this.finish(players, attack, 'Bomb detonated');
      else this.finish(players, defend, 'Time expired');
    }
  }
}
