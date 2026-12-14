import { traceMap } from './hitscan.js';

export function playable(phase) {
  return phase === 'warmup' || phase === 'live' || phase === 'planted';
}

export function sideOf(round, team) {
  return team === round.attackTeam ? 'attack' : 'defend';
}

export function siteAt(sites, player) {
  return sites.find(site => (site.y ?? 0) === (player.y ?? 0) && Math.abs(player.x - site.x) <= site.size / 2 &&
    Math.abs(player.z - site.z) <= site.size / 2);
}

// Used by the server to authorize actions and by the HUD to show prompts.
export function interaction(round, player, map, rules) {
  if (round.phase === 'live' && sideOf(round, player.team) === 'attack') {
    const site = siteAt(map.sites, player);
    if (site) return { action: 'plant', site: site.name };
  }
  if (round.phase !== 'planted' || sideOf(round, player.team) !== 'defend') return;
  const { x, z, site } = round.bomb;
  if ((round.bomb.y ?? 0) !== (player.y ?? 0)) return;
  const dx = x - player.x, dz = z - player.z;
  const distance = Math.hypot(dx, dz);
  if (distance > rules.defuseRadius) return;
  if (distance && traceMap([player.x, (player.y ?? 0) + 0.2, player.z], [dx / distance, 0, dz / distance], map.boxes, distance)) return;
  return { action: 'defuse', site };
}
