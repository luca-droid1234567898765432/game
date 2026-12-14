import './feedback.css';
import { weapons } from '../shared/weapon.js';
import { createMinimap } from './minimap.js';
import { createAudio } from './audio.js';

const get = id => document.getElementById(id);
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function teamTable(rows, team, round, id) {
  const attack = round.attackTeam === team;
  const members = rows.filter(p => p.team === team).sort((a, b) =>
    b.kills - a.kills || a.deaths - b.deaths || b.objectives - a.objectives || a.id - b.id);
  const group = el('section', undefined, attack ? 'atk' : 'def');
  const heading = el('header');
  heading.append(el('h3', attack ? 'Attackers' : 'Defenders'),
    el('span', members.filter(p => p.alive).length + ' / ' + members.length + ' alive'),
    el('strong', round.scores[team]));
  group.append(heading);
  const table = el('table');
  const titles = table.createTHead().insertRow();
  for (const label of ['Player', 'Kills', 'Deaths', 'Obj']) titles.append(el('th', label));
  const body = table.createTBody();
  for (const p of members) {
    const row = body.insertRow();
    if (!p.alive) row.classList.add('dead');
    if (p.id === id) row.classList.add('self');
    const name = row.insertCell();
    const flag = el('i', p.alive ? '' : '×');
    flag.setAttribute('aria-label', p.alive ? 'Alive' : 'Out');
    name.append(flag, el('span', p.name));
    if (p.id === id) name.append(el('small', 'You'));
    for (const n of [p.kills, p.deaths, p.objectives]) row.insertCell().textContent = n;
  }
  group.append(table);
  return group;
}

export function createFeedback() {
  const sound = createAudio();
  const overlay = get('feedback');
  const board = get('scores');
  const feed = get('feed');
  const hit = get('hit-marker');
  let map, minimap;
  let lastFeed, lastBoard, lastHit, serial, tabAt;
  let latest, me;
  let expire;

  function updateScores() {
    if (!latest || board.hidden) return;
    const { round, board: rows } = latest;
    const key = JSON.stringify([round.serial, round.scores, rows]);
    if (key === lastBoard) return;
    lastBoard = key;
    const team = round.attackTeam;
    get('score-sub').textContent = map.name + '   /   ' +
      (round.phase === 'warmup' ? 'Warmup' : 'Round ' + round.number + '   /   First to ' + round.target);
    get('tables').replaceChildren(teamTable(rows, team, round, me), teamTable(rows, 1 - team, round, me));
  }

  function updateFeed(events, round) {
    const key = events.map(e => e.tick + '-' + e.victim.id).join(',');
    if (key === lastFeed) return;
    lastFeed = key;
    function name(p) {
      return el('span', p.name, p.team === round.attackTeam ? 'atk' : 'def');
    }
    feed.replaceChildren(...events.map(e => {
      const line = el('div');
      if (e.killer.id === me || e.victim.id === me) line.classList.add('involved');
      const weapon = el('b', weapons[e.weapon].name);
      line.append(name(e.killer), weapon, el('i', '›'), name(e.victim));
      return line;
    }));
  }

  function hideHit() {
    clearTimeout(expire);
    hit.hidden = true;
  }

  function packet(data, self, ready) {
    latest = data;
    me = self.id;
    if (serial !== data.round.serial) {
      serial = data.round.serial;
      lastHit = undefined;
      hideHit();
      updateFeed([], data.round);
    }
    updateScores();
    if (data.type === 'joined') {
      lastHit = data.hit?.tick;
      return;
    }
    updateFeed(data.feed, data.round);
    const receipt = data.hit && data.hit.tick !== lastHit ? data.hit : null;
    if (receipt) lastHit = receipt.tick;
    if (!ready) return;
    if (receipt) {
      hideHit();
      hit.className = receipt.friendly ? 'friendly' : receipt.lethal ? 'lethal' : '';
      hit.setAttribute('aria-label', receipt.friendly ? 'Friendly hit' : receipt.lethal ? 'Elimination' : 'Hit confirmed');
      hit.hidden = false;
      expire = setTimeout(hideHit, receipt.lethal ? 470 : 250);
    }
    sound.effects(data, self, receipt);
  }

  // A tap pins the board for reading. A longer press works as hold-to-show.
  function scoreboard(down) {
    if (down) {
      if (tabAt !== undefined) return;
      tabAt = performance.now();
      board.hidden = !board.hidden;
      updateScores();
    } else {
      if (performance.now() - tabAt > 280) board.hidden = true;
      tabAt = undefined;
    }
  }

  return {
    setMap(next) {
      map = next;
      minimap = createMinimap(get('minimap'), map);
      lastBoard = undefined;
    },
    packet, scoreboard, toggleSound: sound.toggle,
    draw(player, others, target, round, playing) {
      sound.setActive(playing);
      if (overlay.hidden === playing) overlay.hidden = !playing;
      if (!playing) {
        tabAt = undefined;
        board.hidden = true;
        if (!hit.hidden) hideHit();
        if (!round && latest) {
          lastBoard = lastFeed = lastHit = latest = serial = undefined;
          feed.replaceChildren();
        }
        return;
      }
      if (board.hidden) minimap(player, others, target, round);
    },
  };
}
