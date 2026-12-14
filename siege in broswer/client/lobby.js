import './lobby.css';
import { capacities, defaultDifficulty, difficulties, filledSizes, fillKeys, limits,
  ranges, sides, validCode, validOption } from '../shared/lobby.js';

const get = id => document.getElementById(id);
const localAddress = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

function invitation(value) {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    if (url.origin !== location.origin) return '';
    return (url.searchParams.get('room') ?? '').toUpperCase();
  } catch {
    return trimmed.toUpperCase();
  }
}

function setAddress(code) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  if (url.href !== location.href) history.replaceState(null, '', url);
  return url.href;
}

function element(type, text, className) {
  const item = document.createElement(type);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

export function createLobby(session) {
  const dialog = get('rooms');
  const nickname = get('nickname');
  const invite = get('invite');
  const form = get('room-form');
  const board = get('room-board');
  const start = get('start-match');
  const hint = get('room-hint');
  const notice = get('room-message');
  const leave = get('leave-room');
  const open = get('open-room');
  const openBots = get('open-bots');
  const soloPanel = get('solo');
  const link = get('invite-link');
  const inputs = new Map();
  let room;
  let selected;
  let busy = false;
  let solo = false;
  let difficulty = defaultDifficulty;
  let copyTimer;
  const isHost = () => room && room.host === room.self;

  function message(text) {
    notice.textContent = text;
    notice.hidden = !text;
  }

  function setBusy(value) {
    busy = value;
    get('create-room').disabled = get('join-room').disabled = get('start-solo').disabled = value;
  }

  function show() {
    get('lobby-title').textContent = solo ? 'Bot match' : 'Custom lobby';
    soloPanel.hidden = !solo;
    form.hidden = Boolean(room) || solo;
    board.hidden = !room;
    leave.textContent = room ? 'Leave lobby' : 'Close';
    if (!dialog.open) dialog.showModal();
  }

  function reset() {
    dialog.close();
    room = selected = undefined;
    solo = false;
    setBusy(false);
    setAddress('');
    message('');
    invite.value = '';
  }

  function connect(create) {
    if (busy) return;
    const name = nickname.value.trim();
    if (!/^[\p{L}\p{N} _-]*$/u.test(name)) return message('Use letters, numbers, spaces, hyphens or underscores in your name.');
    const code = invitation(invite.value);
    if (!create && !validCode(code)) return message('Enter a six-character room code or an invite link from this server.');
    setBusy(true);
    message('Connecting…');
    session.connect(create ? { type: 'createRoom', name } : { type: 'joinRoom', code, name });
  }

  function change(key, value) {
    if (!isHost()) return;
    if (!validOption(key, value)) {
      const [min, max] = ranges[key];
      inputs.get(key).value = room.settings[key];
      return message('Enter a whole number between ' + min + ' and ' + max + '.');
    }
    session.send({ type: 'option', key, value });
  }

  for (const [key, label] of [
    ['roundTarget', 'Rounds to win'], ['roundSeconds', 'Round time (sec)'],
    ['startingMoney', 'Starting money ($)'], ['buyPhase', 'Buy phase'], ['friendlyFire', 'Friendly fire'],
  ]) {
    const row = element('label', label);
    const input = element('input');
    if (ranges[key]) {
      input.type = 'number';
      [input.min, input.max] = ranges[key];
      input.addEventListener('change', () => change(key, input.valueAsNumber));
    } else {
      input.type = 'checkbox';
      input.addEventListener('change', () => change(key, input.checked));
    }
    inputs.set(key, input);
    row.append(input);
    get('options').append(row);
  }

  function select(team, player) {
    if (!isHost()) return;
    const source = room.players.find(p => p.id === selected);
    if (source && source.team !== team) {
      session.send({ type: 'assign', id: selected, team, swap: player?.id ?? null });
      selected = undefined;
    } else {
      selected = player && selected !== player.id ? player.id : undefined;
    }
    renderTeams();
  }

  function drawTeam(team, size) {
    const group = element('section', undefined, 'team');
    const members = room.players.filter(p => p.team === team);
    const title = element('header');
    const capacity = element('div', undefined, 'capacity');
    const key = team ? 'defenders' : 'attackers';
    function adjust(delta) {
      const button = element('button', delta > 0 ? '+' : '−');
      button.setAttribute('aria-label', (delta > 0 ? 'Increase ' : 'Decrease ') + key);
      button.disabled = !isHost() || !validOption(key, size + delta) || size + delta < members.length;
      button.addEventListener('click', () => change(key, size + delta));
      return button;
    }
    capacity.append(adjust(-1), element('b', members.length + ' / ' + size), adjust(1));
    title.append(element('h3', sides[team]), capacity);
    group.append(title);
    const fillKey = fillKeys[team];
    const fill = room.settings[fillKey];
    const picker = element('label', 'Bot fill', 'fill-bots');
    const selectLevel = element('select');
    selectLevel.setAttribute('aria-label', sides[team] + ' bot fill');
    for (const level of ['off', ...difficulties]) selectLevel.add(new Option(titleCase(level), level));
    selectLevel.value = fill;
    selectLevel.disabled = !isHost();
    selectLevel.addEventListener('change', () => change(fillKey, selectLevel.value));
    picker.append(selectLevel);
    group.append(picker);
    const source = room.players.find(p => p.id === selected);
    for (let i = 0; i < size; i++) {
      const p = members[i];
      const destination = source && source.team !== team;
      const seat = element('button', undefined, 'seat');
      seat.disabled = !isHost() || (!p && !destination);
      seat.classList.toggle('chosen', Boolean(p && p.id === selected));
      seat.classList.toggle('empty', !p);
      seat.classList.toggle('destination', Boolean(destination));
      seat.append(element('span', String(i + 1).padStart(2, '0'), 'seat-index'));
      const preview = !p && !destination && fill !== 'off';
      const name = p?.name ?? (destination ? 'Move here' : preview ? titleCase(fill) + ' bot' : 'Open slot');
      seat.classList.toggle('bot-seat', preview);
      const caption = element('span', name, 'seat-name');
      caption.title = name;
      seat.append(caption);
      if (preview) seat.append(element('small', 'Auto'));
      if (p && destination) seat.append(element('small', 'Swap'));
      else if (p) {
        if (p.id === room.self) seat.append(element('small', 'You'));
        if (p.id === room.host) seat.append(element('small', 'Host', 'host-tag'));
      }
      seat.addEventListener('click', () => select(team, p));
      group.append(seat);
    }
    return group;
  }

  function renderTeams() {
    const sizes = capacities(room.settings);
    get('teams').replaceChildren(drawTeam(0, sizes[0]), drawTeam(1, sizes[1]));
    const humans = [0, 1].map(team => room.players.filter(p => p.team === team).length);
    const filled = filledSizes(room.settings, humans);
    const ready = filled.every(n => n > 0);
    const auto = filled[0] + filled[1] - room.players.length;
    start.hidden = !isHost();
    start.disabled = !ready || !isHost();
    if (!isHost()) hint.textContent = 'Waiting for the host to start the match.';
    else if (selected) hint.textContent = 'Choose an open slot or swap with a player on the other side.';
    else if (!ready) hint.textContent = 'Add a player or enable bot fill on each side.';
    else hint.textContent = auto ? 'Bots fill empty slots at launch. Friends can still join.' : 'Select a player to move or swap.';
  }

  function update(packet) {
    room = packet;
    setBusy(false);
    if (!room.players.some(p => p.id === selected)) selected = undefined;
    get('room-code').textContent = room.code;
    link.value = setAddress(room.code);
    get('local-note').hidden = !localAddress;
    for (const [key, input] of inputs) {
      input.disabled = !isHost();
      if (input.type === 'checkbox') input.checked = room.settings[key];
      else if (document.activeElement !== input || !isHost()) input.value = room.settings[key];
    }
    renderTeams();
    message(packet.notice);
    show();
  }

  function error(text) {
    setBusy(false);
    if (room) {
      for (const [key, input] of inputs) {
        if (input.type === 'checkbox') input.checked = room.settings[key];
        else input.value = room.settings[key];
      }
      renderTeams();
    }
    message(text);
  }

  function close() {
    session.leave();
    reset();
  }

  function titleCase(text) { return text[0].toUpperCase() + text.slice(1); }
  const descriptions = {
    easy: 'Slower reactions, wider aim and more time in cover.',
    medium: 'Balanced reactions, accuracy and pressure.',
    hard: 'Quick reactions, precise aim and aggressive pushes.',
  };
  function choose(level) {
    difficulty = level;
    get('difficulty-help').textContent = descriptions[level];
  }
  for (const level of difficulties) {
    const label = element('label');
    const input = element('input');
    Object.assign(input, { type: 'radio', name: 'difficulty', value: level, checked: level === difficulty });
    input.addEventListener('change', () => choose(level));
    label.append(input, element('span', titleCase(level)));
    get('levels').append(label);
  }
  choose(difficulty);
  open.disabled = openBots.disabled = false;
  openBots.addEventListener('click', () => {
    solo = true;
    show();
  });
  get('start-solo').addEventListener('click', () => {
    if (busy) return;
    setBusy(true);
    message('Starting match…');
    session.connect({ type: 'botMatch', difficulty });
  });
  open.addEventListener('click', show);
  nickname.maxLength = limits.nameLength;
  get('create-room').addEventListener('click', () => connect(true));
  form.addEventListener('submit', event => {
    event.preventDefault();
    connect(false);
  });
  start.addEventListener('click', () => {
    if (!isHost() || start.disabled) return;
    start.disabled = true;
    session.send({ type: 'start' });
  });
  leave.addEventListener('click', close);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (room) {
      selected = undefined;
      renderTeams();
    } else close();
  });
  get('copy-invite').addEventListener('click', async () => {
    const caption = get('copy-invite').querySelector('span');
    try {
      await navigator.clipboard.writeText(link.value);
      caption.textContent = 'Copied';
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { caption.textContent = 'Copy link'; }, 2000);
    } catch {
      link.focus();
      link.select();
      message('Link selected. Press Ctrl+C to copy it.');
    }
  });
  link.addEventListener('click', () => link.select());

  const code = new URL(location.href).searchParams.get('room');
  if (code !== null) {
    invite.value = code.toUpperCase();
    show();
    if (!validCode(invite.value)) message('Check the code in your invite.');
    else get('join-room').focus();
  }

  return {
    get open() { return dialog.open; },
    update, error, reset,
    launch() {
      dialog.close();
      setBusy(false);
      message('');
      selected = undefined;
    },
    finished() {
      show();
      message('Match finished. Choose a difficulty to play again.');
    },
    disconnected(warning) {
      if (!room && !solo && !dialog.open) return false;
      if (room) invite.value = room.code;
      room = selected = undefined;
      show();
      error(warning);
      return true;
    },
  };
}
