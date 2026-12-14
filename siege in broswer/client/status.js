import mode from '../data/mode.json' with { type: 'json' };

function write(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

// Only follow the teammate selected by the server.
export function createStatus() {
  const health = document.querySelector('#health');
  const number = document.querySelector('#hp');
  const bar = document.querySelector('#hp-fill');
  const banner = document.querySelector('#spectator');
  const out = banner.querySelector('.out');
  const watching = document.querySelector('#watching');
  const cycle = document.querySelector('#cycle');
  const label = document.querySelector('#label');
  const enter = document.querySelector('#enter span');
  const customize = document.querySelector('#customize');
  const controls = document.querySelector('#entry ul');

  function update(player, others, playing, round) {
    const dead = player.alive === false;
    const waiting = dead && !player.participating;
    const eliminated = waiting ? 'Joining next round' : 'Eliminated';
    health.hidden = !playing || !player.alive;
    banner.hidden = !playing || !dead || Boolean(round?.result);
    if (!health.hidden && number.textContent !== String(player.health)) {
      write(number, String(player.health));
      const fraction = player.health / mode.startingHealth;
      bar.style.transform = 'scaleX(' + fraction + ')';
      health.classList.toggle('critical', fraction <= 1 / 3);
    }

    // Pausing or switching tabs leaves the player vulnerable.
    controls.hidden = dead;
    customize.hidden = dead || Boolean(round && !['warmup', 'buy'].includes(round.phase));
    if (!playing && player.alive !== undefined) {
      write(label, dead ? eliminated : 'Paused   /   ' + player.health + ' HP');
      write(enter, dead ? 'Spectate' : 'Resume');
    }
    if (!dead) return;

    write(out, eliminated);
    const allies = others.filter(p => p.team === player.team);
    const target = allies.find(p => p.id === player.watching);
    const who = target?.bot ? 'Spectating bot ' : 'Spectating player ';
    write(watching, target ? who + String(target.id).padStart(2, '0') : 'Waiting for next round');
    cycle.hidden = allies.length < 2;
    return target;
  }

  return { update };
}
