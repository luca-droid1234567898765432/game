import * as THREE from 'three';
import mode from '../data/mode.json' with { type: 'json' };
import { TICK_RATE } from '../shared/network.js';
import { interaction, sideOf, siteAt } from '../shared/rounds.js';
import './round-display.css';

const get = id => document.getElementById(id);
function write(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function beacon(scene) {
  const marker = new THREE.Group();
  const light = new THREE.MeshBasicMaterial({ color: '#ff472b' });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.024, 8, 40), light);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.05;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.33, 0.19, 8),
    new THREE.MeshPhongMaterial({ color: '#222f3b' }));
  base.position.y = 0.1;
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), light);
  crystal.scale.y = 1.45;
  crystal.position.y = 0.55;
  marker.add(ring, base, crystal);
  scene.add(marker);
  return bomb => {
    marker.visible = Boolean(bomb);
    if (!bomb) return;
    marker.position.set(bomb.x, bomb.y ?? 0, bomb.z);
    const time = performance.now() / 1000;
    crystal.rotation.y = time * 2;
    crystal.position.y = 0.56 + Math.sin(time * 4) * 0.04;
    ring.scale.setScalar(1 + 0.1 * Math.sin(time * 6));
  };
}

export function createRoundDisplay(scene) {
  const display = get('match');
  const objective = get('objective');
  const progress = get('progress');
  const outcome = get('outcome');
  const showBeacon = beacon(scene);
  return function update(player, round, playing, map) {
    showBeacon(round?.phase === 'planted' ? round.bomb : null);
    display.hidden = !round;
    if (!round) return;
    const { phase, seconds, number, attackTeam, result, scores, bomb } = round;
    const side = sideOf(round, player.team);
    const warmup = phase === 'warmup';
    const buy = phase === 'buy';
    const swapped = number === round.swapAfter + 1;
    display.classList.toggle('paused', !playing);
    display.classList.toggle('danger', phase === 'planted' || (phase === 'live' && seconds <= 10));
    get('role').className = side;
    write(get('role'), side === 'attack' ? 'Attacker' : 'Defender');
    write(get('cash'), warmup ? 'Warmup' : '$' + player.money);
    write(get('attack-score'), String(scores[attackTeam]));
    write(get('defend-score'), String(scores[1 - attackTeam]));
    write(get('time'), warmup ? '—' : Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'));
    write(get('phase'), warmup ? 'Warmup' : buy ? 'Buy phase' : phase === 'planted' ? 'Bomb  ' + bomb.site :
      phase === 'match' ? 'Match over' : 'Round ' + number);

    outcome.hidden = !result;
    if (result) {
      const win = result.winner === player.team;
      const match = phase === 'match';
      const next = match ? (round.custom ? 'Lobby' : 'New match') : number === round.swapAfter ? 'Switching sides' : 'Next round';
      outcome.classList.toggle('lost', !win);
      write(get('reason'), result.reason);
      write(get('result'), (match ? 'Match' : 'Round') + (win ? ' won' : ' lost'));
      write(get('reward'), (player.participating ? '+$' + player.reward + '   /   ' : '') + next + ' in ' + seconds + 's');
    }
    let text = '';
    let fraction = 0;
    if (playing && player.alive && !result) {
      if (warmup) text = 'Waiting for another player';
      else if (buy) text = (swapped ? 'Sides switched' : 'Round ' + number + '   /   First to ' + round.target) + '     [B]  Buy equipment';
      else {
        const use = interaction(round, player, map, mode);
        if (use) {
          fraction = player.useTicks / (mode[use.action + 'Seconds'] * TICK_RATE);
          const action = use.action === 'plant' ? 'plant' : 'defuse';
          text = (fraction ? (action === 'plant' ? 'Planting' : 'Defusing') : 'Hold [F] to ' + action) + '   /   Site ' + use.site;
        } else if (bomb) {
          const distance = Math.round(Math.hypot(player.x - bomb.x, player.z - bomb.z, player.y - (bomb.y ?? 0)));
          text = (side === 'attack' ? 'Protect' : 'Defuse') + '   /   Site ' + bomb.site + '   /   ' + distance + ' m';
        } else {
          const site = siteAt(map.sites, player);
          text = site ? 'Defend site ' + site.name : side === 'attack' ? 'Plant at A or B' : 'Defend A and B';
        }
      }
    }
    objective.hidden = !text;
    write(get('task'), text);
    progress.parentElement.hidden = !fraction;
    if (fraction) progress.style.transform = 'scaleX(' + fraction + ')';
  };
}
