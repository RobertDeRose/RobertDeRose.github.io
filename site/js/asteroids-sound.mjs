// The game's sound effects and music. Everything is synthesized except the last words, a short
// clip from a film. Browsers keep a page silent until the first click, tap or key press.

const VOLUME = .62, MUSIC = .44, EFFECTS_VOLUME = 1.15;
// Seconds that music is scheduled ahead, so that a slow frame leaves no gap.
const AHEAD = .3;
// Techno in bars of sixteenth notes. Chords are MIDI notes and change with every bar. The acid line
// counts semitones from the root, and null is a rest. In patterns x is loud, o softer and - faint.
const SONGS = {
  letters: { tempo: 126, chords: [[57, 60, 64], [57, 60, 64], [53, 57, 60], [55, 59, 62]], roots: [33, 33, 29, 31], drive: 2, build: true,
    acid: [0, null, 12, 0, null, 0, 3, null, 0, null, 12, 10, null, 7, 0, 3], stab: "x..x..x...x..x..", hat: "o-x-o-x-o-x-o-xo" },
  dive: { tempo: 134, chords: [[57, 60, 64], [53, 57, 60], [57, 60, 64], [55, 59, 62]], roots: [33, 29, 33, 31], drive: 3,
    acid: [0, 0, 12, 0, 3, 0, 12, 10, 0, 0, 15, 12, 0, 7, 10, 12], stab: "x..x..x..x..x.x.", hat: "o-xoo-xoo-xoo-xx" },
  boss: { intro: fanfare, tempo: 144, chords: [[52, 55, 59], [52, 55, 59], [53, 57, 60], [51, 54, 57]], roots: [28, 28, 29, 27], drive: 7,
    acid: [0, 0, 1, 0, 12, 0, 0, 1, 0, 13, 12, 0, 6, 0, 1, 0], stab: "x.....x..x......", hat: "ooxoooxoooxoooxx" },
  won: { intro: daisy, tempo: 0, echo: .42 },
};
const LOUDNESS = { x: 1, o: .5, "-": .22 };
// "Game over, man! Game over!" from Aliens (1986).
const LAST_WORDS = new URL("../audio/game-over.mp3", import.meta.url);

/** @param {number} note MIDI note number. @return {number} Frequency. */
const pitch = (note) => 440 * 2 ** ((note - 69) / 12);

const curves = new Map();

/** @param {number} amount How hard to distort. @return {!WaveShaperNode} */
function distortion(context, amount) {
  if (!curves.has(amount)) curves.set(amount, Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * amount) / Math.tanh(amount)));
  return new WaveShaperNode(context, { curve: curves.get(amount) });
}

/** Fades a note in, holds it, and lets it die away. @return {number} When it ends. */
function shape(param, at, { gain, attack = .003, hold = 0, time }) {
  const end = at + attack + hold + time;
  param.setValueAtTime(.0001, at);
  param.linearRampToValueAtTime(gain, at + attack);
  param.setValueAtTime(gain, at + attack + hold);
  param.exponentialRampToValueAtTime(gain * .02, end);
  param.linearRampToValueAtTime(0, end + .01);
  return end + .01;
}

/** Sends a source through a filter that glides, distortion and an envelope. All but the envelope are optional. */
function patch(out, source, at, { cutoff, cutoffTo = cutoff, filter = "lowpass", q = .7, drive, ...envelope }) {
  const { context } = out, level = context.createGain(), end = shape(level.gain, at, envelope);
  let last = source;
  if (cutoff) {
    const node = new BiquadFilterNode(context, { type: filter, Q: q });
    node.frequency.setValueAtTime(cutoff, at);
    node.frequency.exponentialRampToValueAtTime(cutoffTo, end);
    last = last.connect(node);
  }
  if (drive) last = last.connect(distortion(context, drive));
  last.connect(level).connect(out);
  return end;
}

/** Plays an oscillator that glides between two frequencies. Modulating it at a ratio of its own frequency makes it metallic. */
function tone(out, at, { type = "sine", from, to = from, detune = 0, ratio, depth = 1, ...sound }) {
  const { context } = out, source = new OscillatorNode(context, { type, detune });
  const end = patch(out, source, at, sound);
  source.frequency.setValueAtTime(from, at);
  source.frequency.exponentialRampToValueAtTime(to, end);
  if (ratio) {
    const modulator = new OscillatorNode(context, { frequency: from * ratio }), amount = context.createGain();
    amount.gain.setValueAtTime(from * depth, at);
    amount.gain.exponentialRampToValueAtTime(from * depth * .05, end);
    modulator.connect(amount).connect(source.frequency);
    modulator.start(at);
    modulator.stop(end);
  }
  source.start(at);
  source.stop(end);
}

const noises = new WeakMap();

/** Plays filtered noise. */
function noise(out, at, sound) {
  const { context } = out;
  if (!noises.has(context)) {
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    buffer.getChannelData(0).forEach((_, i, data) => { data[i] = Math.random() * 2 - 1; });
    noises.set(context, buffer);
  }
  const source = new AudioBufferSourceNode(context, { buffer: noises.get(context), loop: true });
  const end = patch(out, source, at, sound);
  source.start(at, Math.random());
  source.stop(end);
}

/** Plays a chord on a wall of detuned saws. */
function saws(out, at, notes, sound) {
  for (const note of notes) {
    for (const detune of [-14, -5, 6, 13]) tone(out, at, { type: "sawtooth", from: pitch(note), detune, ...sound });
  }
}

/** A techno kick: a click, a fast drop in pitch and a distorted tail. */
function kick(out, at, { gain, drive, time = .3 }) {
  const { context } = out, source = context.createOscillator(), level = context.createGain();
  source.frequency.setValueAtTime(260, at);
  source.frequency.exponentialRampToValueAtTime(58, at + .05);
  source.frequency.exponentialRampToValueAtTime(43, at + time);
  const end = shape(level.gain, at, { gain: 1, attack: .001, hold: .05, time });
  source.connect(level).connect(distortion(context, drive)).connect(new GainNode(context, { gain })).connect(out);
  source.start(at);
  source.stop(end);
  noise(out, at, { filter: "highpass", cutoff: 3500, gain: gain * .35, time: .012 });
}

/** @param {!Object} rig The channels of a song: drums, synths that duck under the kick, room and echo. */
function crash(rig, at) {
  noise(rig.drums, at, { filter: "highpass", cutoff: 5200, gain: .2, time: 1.3 });
  noise(rig.room, at, { cutoff: 3000, cutoffTo: 200, gain: .3, time: .5 });
  tone(rig.drums, at, { from: 110, to: 28, gain: .5, time: .9 });
}

/** The sunrise from Strauss's "Also sprach Zarathustra" (1896), on a wall of synths. @return {number} When it ends. */
function fanfare(rig, at) {
  const hit = (/** number */ wait, /** !Array<number> */ notes, /** number */ hold, /** number */ gain) => {
    for (const [out, level] of [[rig.synths, gain], [rig.room, gain * .5]]) {
      saws(out, at + wait, notes, { cutoff: 700, cutoffTo: 4200, q: 1.5, gain: level, attack: .03, hold, time: .3 });
    }
  };
  for (const detune of [-8, 8]) tone(rig.synths, at, { type: "sawtooth", from: pitch(28), detune, cutoff: 90, cutoffTo: 500, drive: 3, gain: .16, attack: .5, hold: 4.2, time: .5 });
  hit(.3, [60, 48], .55, .055);
  hit(1.2, [67, 55], .55, .055);
  hit(2.1, [72, 60], .7, .06);
  hit(3.15, [60, 64, 67, 72, 76], .02, .032);
  hit(3.4, [60, 63, 67, 72, 75], 1.4, .032);
  for (let i = 0; i < 8; i++) kick(rig.drums, at + 3.7 + i * .2, { gain: .3 + i * .03, drive: 4, time: .16 });
  noise(rig.synths, at + 3.2, { filter: "bandpass", cutoff: 400, cutoffTo: 9000, q: 1.4, gain: .3, attack: 2.1, time: .06 });
  return at + 5.4;
}

/** "Daisy Bell" (1892), slowing down and sinking the way HAL sings it. @return {number} When it ends. */
function daisy(rig, at) {
  const song = [[74, 3], [71, 3], [67, 3], [62, 3], [64, 1], [66, 1], [67, 1], [64, 2], [67, 1], [62, 6]];
  let beat = .26, sink = 0;
  for (const [note, beats] of song) {
    const time = beats * beat, from = pitch(note - 12 - sink), to = pitch(note - 12 - sink * 1.35);
    const voice = { from, to, attack: .02, hold: time * .6, time: time * .38 };
    // Two resonances make a buzzing saw sound like a machine that sings.
    for (const [cutoff, gain] of [[620, .5], [1250, .28]]) tone(rig.synths, at, { type: "sawtooth", filter: "bandpass", cutoff, q: 5, drive: 2, gain, ...voice });
    tone(rig.synths, at, { type: "triangle", gain: .12, ...voice });
    tone(rig.echo, at, { type: "sawtooth", filter: "bandpass", cutoff: 1250, q: 5, gain: .3, ...voice });
    tone(rig.room, at, { type: "sawtooth", filter: "bandpass", cutoff: 620, q: 4, gain: .3, ...voice });
    at += time;
    beat *= 1.07;
    sink += .28;
  }
  return at;
}

/** Plays one sixteenth note of a song. It runs in phrases of sixteen bars that end in a build-up and a drop. */
function playStep(rig, song, step, at, length) {
  const bar = Math.floor(step / 16), beat = step % 16, phrase = bar % 16;
  const chord = song.chords[bar % 4], root = song.roots[bar % 4], first = song.build && bar < 16;
  const rising = phrase > 13, full = !first || bar > 3;
  const loud = (/** string */ pattern) => LOUDNESS[pattern[beat]] ?? 0;

  if (beat === 0 && (phrase === 0 || (first && bar === 4))) crash(rig, at);
  if (!rising && beat % 4 === 0) {
    kick(rig.drums, at, { gain: .52, drive: song.drive, time: .2 });
    // Everything else ducks under the kick. That is the pumping.
    rig.synths.gain.setTargetAtTime(.12, at, .004);
    rig.synths.gain.setTargetAtTime(1, at + length * .9, length * .7);
  }
  if (!rising && beat % 4 !== 0) {
    tone(rig.synths, at, { type: "sawtooth", from: pitch(root), cutoff: 620, cutoffTo: 150, q: 4, drive: 2, gain: .24, time: length * .85 });
    tone(rig.synths, at, { from: pitch(root), gain: .16, time: length });
  }
  if (loud(song.hat) && !(first && bar < 1)) {
    const open = beat % 4 === 2;
    noise(rig.synths, at, { filter: "highpass", cutoff: open ? 7000 : 9500, gain: loud(song.hat) * .5, time: open ? length * 1.3 : .03 });
  }
  if (full && !rising && beat % 8 === 4) {
    for (const wait of [0, .011, .024]) noise(rig.drums, at + wait, { filter: "bandpass", cutoff: 1700, q: 1.1, gain: .75, time: wait ? .13 : .012 });
    noise(rig.room, at, { filter: "bandpass", cutoff: 1900, gain: .4, time: .09 });
  }

  const semitones = song.acid[beat];
  if (semitones !== null && !(first && bar < 2)) {
    // The filter opens over eight bars and closes again.
    const open = .5 - .5 * Math.cos(step / 128 * Math.PI), accent = beat % 5 === 2, cutoff = (380 + open * 2300) * (accent ? 1.7 : 1);
    const slide = accent ? song.acid[(beat + 1) % 16] ?? semitones : semitones;
    const line = { type: "sawtooth", from: pitch(root + 12 + semitones), to: pitch(root + 12 + slide), cutoff, cutoffTo: cutoff * .22, q: 13, drive: song.drive, time: length * (accent ? 1.5 : .85) };
    tone(rig.synths, at, { ...line, gain: accent ? .3 : .22 });
    if (accent) tone(rig.echo, at, { ...line, gain: .16 });
  }
  if (full && loud(song.stab)) {
    const sound = { cutoff: 5200, cutoffTo: 600, q: 2, time: length * 2.2 };
    saws(rig.synths, at, chord.map((note) => note + 12), { ...sound, gain: .075 });
    saws(rig.echo, at, [chord[0] + 12, chord[2] + 12], { ...sound, gain: .035 });
    saws(rig.room, at, [chord[1] + 12], { ...sound, gain: .05 });
  }
  if (beat === 0) saws(rig.synths, at, chord, { cutoff: rising ? 500 : 420, cutoffTo: rising ? 3800 : 1200, gain: .034, attack: .05, hold: length * 13, time: length * 2.5 });

  if (!rising) return;
  if (phrase === 14 && beat === 0) {
    noise(rig.synths, at, { filter: "bandpass", cutoff: 350, cutoffTo: 9500, q: 1.6, gain: .34, attack: length * 31, time: length });
    tone(rig.synths, at, { type: "sawtooth", from: pitch(root + 12), to: pitch(root + 36), cutoff: 500, cutoffTo: 5000, q: 4, gain: .07, attack: length * 30, time: length });
  }
  // The snare doubles its speed on the way to the drop.
  const roll = phrase === 14 ? 4 : beat < 8 ? 2 : 1;
  if (beat % roll === 0) noise(rig.drums, at, { filter: "bandpass", cutoff: 1500 + (step % 32) * 90, gain: .14 + (step % 32) * .006, time: .07 });
}

// How much of an effect goes to the room and the echo.
const SENDS = {
  laser: { echo: .1 }, boom: { room: .35 }, lost: { room: .5, echo: .3 }, launch: { room: .3 }, power: { echo: .4, room: .2 }, life: { echo: .4, room: .3 },
  dive: { room: .25 }, door: { room: .45 }, bug: { echo: .25 }, alarm: { room: .35 }, slam: { room: .55 }, glitch: { echo: .3 }, eye: { echo: .25, room: .2 },
};
const EFFECTS = {
  laser(out, at, { strong }) {
    // No two shots sound quite the same.
    const bend = 1 + (Math.random() - .5) * .12, low = strong ? .55 : 1;
    tone(out, at, { type: "sawtooth", from: 2900 * bend * low, to: 150, cutoff: 7000, cutoffTo: 700, q: 6, drive: strong ? 5 : 3, gain: .42, attack: .001, time: strong ? .17 : .1 });
    tone(out, at, { from: 1100 * bend * low, to: 70, gain: .26, attack: .001, time: strong ? .15 : .08 });
    noise(out, at, { filter: "highpass", cutoff: 6000, gain: .2, attack: .001, time: .015 });
  },
  hit(out, at) {
    tone(out, at, { from: 620 + Math.random() * 260, to: 180, ratio: 2.76, depth: 3, gain: .36, attack: .001, time: .06 });
    noise(out, at, { filter: "bandpass", cutoff: 5200, cutoffTo: 1800, q: 2, gain: .6, attack: .001, time: .035 });
  },
  boom(out, at, { size }) {
    noise(out, at, { cutoff: 9000, cutoffTo: 90, q: 1.5, drive: 4, gain: .2 + size * .22, attack: .001, time: .22 + size * .75 });
    tone(out, at, { from: 190, to: 27, drive: 2.5, gain: .32 + size * .3, attack: .001, time: .3 + size * .7 });
    noise(out, at, { filter: "highpass", cutoff: 4500, gain: .25, attack: .001, time: .03 });
  },
  lost(out, at) {
    EFFECTS.boom(out, at, { size: 1 });
    // The power goes out.
    for (const detune of [-16, 0, 15]) tone(out, at, { type: "sawtooth", from: 880, to: 28, detune, cutoff: 5200, cutoffTo: 120, q: 5, drive: 3, gain: .12, time: 1.3 });
    EFFECTS.glitch(out, at + .06);
  },
  launch(out, at) {
    noise(out, at, { filter: "bandpass", cutoff: 300, cutoffTo: 8000, q: 2, gain: .3, attack: .35, time: .08 });
    for (const detune of [-14, 14]) tone(out, at, { type: "sawtooth", from: 110, to: 880, detune, cutoff: 500, cutoffTo: 5000, q: 4, gain: .08, attack: .3, time: .15 });
    kick(out, at + .4, { gain: .3, drive: 3, time: .2 });
  },
  power(out, at) {
    [69, 72, 76, 81, 84, 88].forEach((note, i) => {
      for (const detune of [-10, 10]) tone(out, at + i * .042, { type: "sawtooth", from: pitch(note), detune, cutoff: 7000, cutoffTo: 900, q: 4, gain: .11, time: .13 });
    });
  },
  life(out, at) {
    [64, 68, 71, 76, 80, 83, 88].forEach((note, i) => {
      for (const detune of [-10, 10]) tone(out, at + i * .055, { type: "sawtooth", from: pitch(note), detune, cutoff: 8000, cutoffTo: 1200, q: 3, gain: .1, time: .2 });
    });
    tone(out, at, { from: 220, to: 41, gain: .35, time: .6 });
  },
  dive(out, at) {
    for (const detune of [-20, 20]) tone(out, at, { type: "sawtooth", from: 1900, to: 130, detune, cutoff: 6000, cutoffTo: 400, q: 7, drive: 2, gain: .17, attack: .02, time: .55 });
  },
  door(out, at) {
    tone(out, at, { from: 62, to: 88, ratio: 1.41, depth: 7, drive: 2, gain: .22, attack: .06, hold: .2, time: .5 });
    tone(out, at, { type: "square", from: 140, to: 420, cutoff: 900, q: 8, gain: .08, attack: .05, time: .45 });
    noise(out, at + .42, { filter: "highpass", cutoff: 3500, cutoffTo: 9000, gain: .16, attack: .02, time: .4 });
  },
  bug(out, at) {
    for (let i = 0; i < 7; i++) {
      tone(out, at + i * .032, { from: 900 + Math.random() * 1700, to: 500, ratio: 1.5 + Math.random() * 3, depth: 4, cutoff: 6500, gain: .22, attack: .001, time: .022 });
    }
  },
  error(out, at) {
    for (let i = 0; i < 4; i++) {
      for (const from of [110, 116.5, 233]) tone(out, at + i * .065, { type: "square", from, cutoff: 2600, q: 3, drive: 5, gain: .1, attack: .001, hold: .03, time: .012 });
    }
  },
  alarm(out, at) {
    for (let i = 0; i < 4; i++) {
      for (const detune of [-12, 12]) tone(out, at + i * .17, { type: "sawtooth", from: i % 2 ? 466 : 622, detune, cutoff: 3200, q: 3, drive: 2, gain: .08, hold: .09, time: .05 });
    }
  },
  slam(out, at) {
    kick(out, at, { gain: .5, drive: 6, time: .45 });
    noise(out, at, { cutoff: 7000, cutoffTo: 60, drive: 5, gain: .35, attack: .001, time: .45 });
  },
  glitch(out, at) {
    for (let i = 0; i < 10; i++) {
      tone(out, at + i * .026, { type: "square", from: 90 * 2 ** (Math.random() * 5), ratio: i % 3 ? undefined : 3.3, depth: 5, cutoff: 5500, gain: .15, attack: .001, hold: .012, time: .006 });
    }
  },
  eye(out, at) {
    tone(out, at, { from: 988, to: 960, ratio: 3.51, depth: 2.5, gain: .32, attack: .001, time: .2 });
    tone(out, at, { type: "square", from: 247, to: 120, cutoff: 1800, gain: .07, attack: .001, time: .07 });
  },
};

/** @return {!AudioBuffer} The sound of a large, dark hall. */
function hall(context) {
  const { sampleRate } = context, buffer = context.createBuffer(2, sampleRate * 1.7, sampleRate);
  for (const side of [0, 1]) {
    buffer.getChannelData(side).forEach((_, i, data) => { data[i] = (Math.random() * 2 - 1) * Math.exp(-i / sampleRate * 3.6); });
  }
  return buffer;
}

// The choice lasts until the page reloads.
let muted = false;

/**
 * @param {function()} onStart Called once the browser lets the page make sound.
 * @return {!Object} The sound of one visit to the game.
 */
export function createSound(onStart) {
  let context = null, master, music, effects, room, echo, delays;
  let song = null, rig = null, next = 0, step = 0;
  let words = null, speaking = null;
  const running = () => context?.state === "running";

  /** Turns the sound on. Browsers allow that only while they handle a click, a tap or a key press. */
  function unlock() {
    if (!context) {
      try {
        context = new AudioContext();
      } catch {
        return;
      }
      context.addEventListener("statechange", () => { if (running()) onStart(); });
      master = context.createGain();
      music = context.createGain();
      effects = context.createGain();
      master.gain.value = muted ? 0 : VOLUME;
      music.gain.value = MUSIC;
      music.connect(master);
      effects.gain.value = EFFECTS_VOLUME;
      effects.connect(master);
      // The compressor keeps a pile of explosions from distorting.
      const compressor = new DynamicsCompressorNode(context, { threshold: -14, knee: 10, ratio: 8 });
      master.connect(compressor).connect(context.destination);
      room = new ConvolverNode(context, { buffer: hall(context) });
      room.connect(new GainNode(context, { gain: .9 })).connect(master);
      // The echo bounces from side to side and gets duller.
      delays = [context.createDelay(), context.createDelay()];
      echo = new BiquadFilterNode(context, { type: "bandpass", frequency: 1600, Q: .4 });
      echo.connect(delays[0]).connect(delays[1]).connect(new GainNode(context, { gain: .45 })).connect(echo);
      delays.forEach((delay, i) => delay.connect(new StereoPannerNode(context, { pan: i ? .7 : -.7 })).connect(master));
      setEcho(.33);
      // The game does without the last words if they cannot load.
      fetch(LAST_WORDS).then((response) => response.arrayBuffer()).then((data) => context.decodeAudioData(data))
        .then((buffer) => { words = buffer; }).catch(() => {});
    }
    if (context.state !== "running" && context.state !== "closed") context.resume().catch(() => {});
  }

  /** @param {number} time Seconds between echoes. */
  function setEcho(time) {
    for (const delay of delays) delay.delayTime.value = time;
  }

  /** @param {string} name @param {{x: (number|undefined), size: (number|undefined), strong: (boolean|undefined)}=} options x runs from 0 to 1. */
  function play(name, options = {}) {
    if (muted || !running()) return;
    const side = context.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, (options.x ?? .5) * 1.4 - .7));
    side.connect(effects);
    for (const [send, gain] of Object.entries(SENDS[name] ?? {})) side.connect(new GainNode(context, { gain })).connect(send === "room" ? room : echo);
    EFFECTS[name](side, context.currentTime, options);
  }

  /** Changes the song and cuts off the last words. @param {?string} name A key of SONGS, or null for silence. */
  function setMusic(name) {
    speaking?.stop();
    speaking = null;
    song = SONGS[name] ?? null;
    if (rig) {
      for (const channel of Object.values(rig.faders)) channel.gain.setTargetAtTime(0, context.currentTime, .08);
    }
    rig = null;
  }

  /** Gives a song its own channels, so that it can fade out while the next one starts. */
  function createRig() {
    const faders = { dry: context.createGain(), room: context.createGain(), echo: context.createGain() };
    faders.dry.connect(music);
    faders.room.connect(new GainNode(context, { gain: MUSIC })).connect(room);
    faders.echo.connect(new GainNode(context, { gain: MUSIC })).connect(echo);
    const channels = { drums: faders.dry, synths: faders.dry, room: faders.room, echo: faders.echo };
    for (const [name, fader] of Object.entries(channels)) {
      channels[name] = context.createGain();
      channels[name].connect(fader);
    }
    return { ...channels, faders };
  }

  /** Schedules the next moment of music. Called on every frame, so the music rests when the game does. */
  function update() {
    if (!song || !running()) return;
    const now = context.currentTime;
    if (!rig) {
      rig = createRig();
      setEcho(song.tempo ? 45 / song.tempo : song.echo);
      step = 0;
      next = now + .05;
      if (song.intro) next = song.intro(rig, next);
    }
    if (!song.tempo) return;
    if (next < now) next = now + .02;
    const length = 15 / song.tempo;
    for (; next < now + AHEAD; next += length, step++) playStep(rig, song, step, next, length);
  }

  /** Plays the last words. */
  function panic() {
    if (muted || !running() || !words) return;
    speaking = context.createBufferSource();
    speaking.buffer = words;
    speaking.connect(effects);
    speaking.start();
  }

  /** @return {boolean} Whether the sound is off now. */
  function toggle() {
    muted = !muted;
    if (context) master.gain.setTargetAtTime(muted ? 0 : VOLUME, context.currentTime, .02);
    return muted;
  }

  function close() {
    context?.close();
  }

  if (navigator.userActivation?.hasBeenActive) unlock();
  return { unlock, play, music: setMusic, update, panic, toggle, close, isMuted: () => muted };
}
