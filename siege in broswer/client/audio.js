import { RIFLE_ID } from '../shared/network.js';

// Short original sounds, synthesized once at the device sample rate.
// Each layer has its own envelope. Low-pass filtered noise gives the
// transients some body without the harshness of full-volume white noise.
export function synthesize(rate) {
  const clips = {};
  function clip(name, duration, layers) {
    const samples = new Float32Array(Math.ceil(rate * duration));
    for (const [start, length, gain, frequency, endFrequency, noise = 0] of layers) {
      let phase = 0, low = 0;
      const offset = Math.floor(start * rate);
      for (let n = 0; n < length * rate && n + offset < samples.length; n++) {
        const t = n / rate, u = t / length;
        phase += 2 * Math.PI * (frequency + (endFrequency - frequency) * u) / rate;
        low += noise * (2 * Math.random() - 1 - low);
        const envelope = Math.min(t * 900, 1) * (1 - u) ** 3;
        samples[n + offset] += gain * envelope * (noise ? low : Math.sin(phase));
      }
    }
    clips[name] = samples;
  }
  clip('rifle', 0.36, [
    [0, 0.08, 0.68, 0, 0, 0.78], [0, 0.145, 0.54, 165, 36],
    [0.009, 0.32, 0.66, 0, 0, 0.14], [0.062, 0.12, 0.17, 0, 0, 0.34],
  ]);
  clip('pistol', 0.25, [
    [0, 0.055, 0.75, 0, 0, 0.95], [0, 0.085, 0.48, 270, 55], [0.018, 0.21, 0.52, 0, 0, 0.21],
  ]);
  clip('step', 0.16, [[0, 0.13, 0.28, 108, 40], [0.012, 0.14, 0.48, 0, 0, 0.2]]);
  clip('reload', 0.46, [
    [0, 0.09, 0.42, 0, 0, 0.8], [0.04, 0.09, 0.19, 800, 340],
    [0.32, 0.14, 0.48, 0, 0, 0.44], [0.33, 0.065, 0.22, 360, 90],
  ]);
  clip('ready', 0.13, [[0, 0.12, 0.38, 0, 0, 0.54], [0.025, 0.1, 0.18, 690, 540]]);
  clip('hit', 0.11, [[0, 0.055, 0.4, 1980, 780], [0.009, 0.09, 0.3, 0, 0, 0.91]]);
  clip('out', 0.28, [[0, 0.1, 0.42, 1550, 640], [0.045, 0.23, 0.32, 900, 250]]);
  clip('hurt', 0.22, [[0, 0.21, 0.54, 83, 38], [0, 0.1, 0.6, 0, 0, 0.21]]);
  clip('tick', 0.16, [[0, 0.16, 0.29, 1060, 1060]]);
  clip('plant', 0.35, [[0, 0.18, 0.27, 600, 600], [0.11, 0.22, 0.27, 1060, 1060]]);
  clip('live', 0.38, [[0, 0.22, 0.25, 440, 440], [0.09, 0.27, 0.26, 660, 660]]);
  clip('win', 1, [[0, 0.42, 0.28, 440, 440], [0.12, 0.51, 0.27, 554, 554], [0.24, 0.73, 0.27, 660, 660]]);
  clip('loss', 1, [[0, 0.52, 0.27, 330, 330], [0.16, 0.81, 0.32, 220, 220]]);
  clip('blast', 1.18, [[0, 0.84, 0.65, 84, 29], [0, 1.15, 1, 0, 0, 0.16], [0, 0.16, 0.58, 0, 0, 0.81]]);
  return clips;
}

export function spatial(listener, source, range) {
  const dx = source.x - listener.x, dz = source.z - listener.z;
  const distance = Math.hypot(dx, dz, (source.y ?? 0) - (listener.y ?? 0));
  const right = dx * Math.cos(listener.yaw) - dz * Math.sin(listener.yaw);
  return { pan: right / Math.max(1, distance), volume: Math.max(0, 1 - distance / range) ** 2 };
}

// The same mix can be rendered with an OfflineAudioContext in browser tests.
export function createMixer(context) {
  const buffers = {};
  const master = context.createGain();
  master.gain.value = 0;
  const limiter = context.createDynamicsCompressor();
  master.connect(limiter).connect(context.destination);
  for (const [id, samples] of Object.entries(synthesize(context.sampleRate))) {
    const clip = context.createBuffer(1, samples.length, context.sampleRate);
    clip.copyToChannel(samples, 0);
    buffers[id] = clip;
  }
  function play(id, volume, pan) {
    const source = context.createBufferSource();
    source.buffer = buffers[id];
    const level = context.createGain();
    level.gain.value = volume;
    const stereo = context.createStereoPanner();
    stereo.pan.value = Math.min(1, Math.max(-1, pan));
    if (id === 'step') source.playbackRate.value = 0.9 + Math.random() * 0.2;
    source.connect(level).connect(stereo).connect(master);
    source.start();
  }
  return {
    play,
    audible(on) { master.gain.setTargetAtTime(on ? 0.42 : 0, context.currentTime, 0.008); },
  };
}

export function createAudio() {
  const button = document.getElementById('sound');
  const notice = document.getElementById('sound-status');
  let context, mixer, active = false, muted = false, timeout;
  let previous;
  const strides = new Map();
  try { muted = localStorage.getItem('breakline-muted') === 'true'; } catch { /* Session only. */ }

  function sync() {
    button.setAttribute('aria-pressed', String(!muted));
    button.title = muted ? 'Turn sound on (M)' : 'Mute sound (M)';
    button.setAttribute('aria-label', button.title);
    mixer?.audible(active && !muted);
    clearTimeout(timeout);
    notice.hidden = !muted;
    notice.textContent = muted ? 'M  /  Muted' : 'Sound on';
  }
  function enable() {
    if (muted || !window.AudioContext) return;
    if (!context) {
      try { context = new AudioContext(); } catch { return; }
      mixer = createMixer(context);
      sync();
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
  }
  function play(id, volume = 1, pan = 0) {
    if (!active || muted || context?.state !== 'running' || volume <= 0.01) return;
    mixer.play(id, volume, pan);
  }
  function toggle() {
    muted = !muted;
    try { localStorage.setItem('breakline-muted', String(muted)); } catch { /* Session only. */ }
    enable();
    sync();
    if (active && !muted) {
      notice.hidden = false;
      timeout = setTimeout(() => { notice.hidden = true; }, 1400);
      play('ready');
    }
  }
  sync();
  button.addEventListener('click', toggle);
  document.addEventListener('pointerdown', enable, true);
  document.addEventListener('keydown', enable, true);

  function effects(packet, self, hit) {
    const { round, players, shots, gun, health } = packet;
    const listener = self.alive ? self : players.find(p => p.id === packet.watching);
    const old = previous;
    previous = packet;
    if (!old || old.round.serial !== round.serial || old.watching !== packet.watching) strides.clear();
    if (old?.round.serial === round.serial) {
      if (old.health > health) play('hurt');
      if (!old.gun.reloadLeft && gun.reloadLeft) play('reload');
      if (old.gun.reloadLeft && !gun.reloadLeft && gun.ammo > old.gun.ammo) play('ready');
      if (old.round.phase !== round.phase) {
        if (round.phase === 'live') play('live');
        if (round.phase === 'planted') play('plant');
        if (round.result) {
          if (round.result.reason === 'Bomb detonated') play('blast');
          play(round.result.winner === self.team ? 'win' : 'loss');
        }
      } else if (old.round.seconds !== round.seconds &&
          (round.phase === 'planted' || (round.phase === 'buy' && round.seconds <= 3))) {
        play('tick', round.seconds <= 5 ? 0.85 : 0.43);
      }
    }
    if (hit) play(hit.lethal ? 'out' : 'hit');
    if (!listener) return;
    for (const id of strides.keys()) {
      if (!players.some(p => p.id === id && p.alive)) strides.delete(id);
    }
    // Spectators use only the server-filtered camera view and sound sources.
    for (const shot of shots) {
      const source = players.find(p => p.id === shot.source);
      if (!source) continue;
      const { pan, volume } = spatial(listener, source, 45);
      play(shot.weapon === RIFLE_ID ? 'rifle' : 'pistol', shot.volume * volume *
        (source === listener ? 1 : 0.62), pan);
    }
    for (const p of players) {
      if (!p.alive || p.stance === 'prone') continue;
      const last = strides.get(p.id);
      const step = last ? Math.hypot(p.x - last.x, p.z - last.z) : 0;
      let travel = step < 1 && last ? last.travel + step : 0;
      if (travel > (p.sprinting ? 1.85 : 1.6)) {
        const { pan, volume } = spatial(listener, p, 16);
        play('step', (p.sprinting ? 0.83 : p.stance === 'crouch' ? 0.18 : 0.5) * volume, pan);
        travel = 0;
      }
      strides.set(p.id, { x: p.x, z: p.z, travel });
    }
  }
  return {
    toggle, effects,
    setActive(value) {
      if (value === active) return;
      active = value;
      previous = undefined;
      strides.clear();
      sync();
    },
  };
}
