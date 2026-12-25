// The game's sound effects and music. Everything is synthesized except the last words, a short
// clip from a film. Browsers keep a page silent until the first click, tap or key press.

const VOLUME = .62, MUSIC = .48, EFFECTS_VOLUME = .9;
// Seconds that music is scheduled ahead, so that a slow frame leaves no gap.
const AHEAD = .3;
// Songs loop over four bars of sixteenth notes. Notes are MIDI numbers, and zero is a rest.
// The lead has eighth notes.
const HARMONY = { bass: [33, 29, 36, 31], chords: [[57, 60, 64], [57, 60, 65], [55, 60, 64], [55, 59, 62]] };
const SONGS = {
  letters: { ...HARMONY, tempo: 108, pulse: "x..x..x.x..x..x.", kick: "x.......x.......", snare: "............x...", hat: "..x...x...x...x." },
  dive: { ...HARMONY, tempo: 128, pulse: "x.xxx.xxx.xxx.xx", kick: "x...x...x...x...", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.xx",
    lead: [76, 0, 72, 74, 76, 0, 81, 0, 77, 0, 76, 74, 72, 0, 69, 0, 76, 0, 79, 0, 76, 74, 72, 0, 74, 0, 71, 0, 74, 0, 79, 0] },
  boss: { intro: fanfare, bass: [28, 28, 29, 26], chords: [[52, 55, 59], [52, 55, 59], [53, 57, 60], [50, 53, 57]], tempo: 138,
    pulse: "xxxxxxxxxxxxxxxx", kick: "x..x..x.x..x..x.", snare: "....x.......x..x", hat: "x.x.x.x.x.x.x.x.",
    lead: [64, 0, 0, 65, 0, 0, 64, 0, 0, 0, 0, 0, 62, 0, 64, 0, 65, 0, 0, 64, 0, 0, 62, 0, 0, 0, 0, 0, 59, 0, 62, 0] },
  won: { intro: daisy },
};
// "Game over, man! Game over!" from Aliens (1986).
const LAST_WORDS = new URL("../audio/game-over.mp3", import.meta.url);

/**
 * @param {number} note MIDI note number.
 * @return {number} Frequency in hertz.
 */
const pitch = (note) => 440 * 2 ** ((note - 69) / 12);

/**
 * How a note swells and dies away. Times are in seconds.
 * @typedef {{gain: number, attack: (number|undefined), hold: (number|undefined), time: number}} Envelope
 */

/**
 * What shapes a source on its way out. A filter glides from "cutoff" to "cutoffTo", in hertz.
 * @typedef {{cutoff: (number|undefined), cutoffTo: (number|undefined), filter: (string|undefined), q: (number|undefined),
 *     drive: (number|undefined), gain: number, attack: (number|undefined), hold: (number|undefined), time: number}} Patch
 */

const curves = new Map();

/**
 * @param {!BaseAudioContext} context
 * @param {number} amount How hard to distort.
 * @return {!WaveShaperNode}
 */
function distortion(context, amount) {
  if (!curves.has(amount)) curves.set(amount, Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * amount) / Math.tanh(amount)));
  return new WaveShaperNode(context, { curve: curves.get(amount) });
}

/**
 * Fades a note in, holds it, and lets it die away.
 * @param {!AudioParam} param
 * @param {number} at When it starts.
 * @param {!Envelope} envelope
 * @return {number} When it ends.
 */
function shape(param, at, { gain, attack = .003, hold = 0, time }) {
  const end = at + attack + hold + time;
  param.setValueAtTime(.0001, at);
  param.linearRampToValueAtTime(gain, at + attack);
  param.setValueAtTime(gain, at + attack + hold);
  param.exponentialRampToValueAtTime(gain * .02, end);
  param.linearRampToValueAtTime(0, end + .01);
  return end + .01;
}

/**
 * Sends a source through a filter that glides, distortion and an envelope. All but the envelope are optional.
 * @param {!AudioNode} out
 * @param {!AudioNode} source
 * @param {number} at When it starts.
 * @param {!Patch} sound
 * @return {number} When it ends.
 */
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

/**
 * Plays an oscillator that glides between two frequencies. Modulating it at a ratio of its own frequency makes it metallic.
 * @param {!AudioNode} out
 * @param {number} at When it starts.
 * @param {!Object} sound A Patch with the oscillator's type, detune in cents, "from" and "to" in hertz, and the "ratio"
 *     and "depth" of the modulation.
 */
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

/**
 * Plays filtered noise.
 * @param {!AudioNode} out
 * @param {number} at When it starts.
 * @param {!Patch} sound
 */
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

/**
 * A heavy drum: a click, a fast drop in pitch and a distorted tail.
 * @param {!AudioNode} out
 * @param {number} at When it starts.
 * @param {{gain: number, drive: number, time: (number|undefined)}} sound
 */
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

/**
 * Plays a chord on three slightly detuned saws per note.
 * @param {!AudioNode} out
 * @param {number} at When it starts.
 * @param {!Array<number>} notes MIDI note numbers.
 * @param {number} hold Seconds at full volume.
 * @param {number} gain
 */
function brass(out, at, notes, hold, gain) {
  for (const note of notes) {
    for (const detune of [-9, 0, 8]) tone(out, at, { type: "sawtooth", from: pitch(note), detune, cutoff: 1900, gain, attack: .05, hold, time: .35 });
  }
}

/**
 * The sunrise from Strauss's "Also sprach Zarathustra" (1896).
 * @param {!AudioNode} out
 * @param {number} at When it starts.
 * @return {number} When it ends.
 */
function fanfare(out, at) {
  tone(out, at, { type: "sawtooth", from: pitch(24), cutoff: 260, gain: .22, attack: .4, hold: 4.6, time: .8 });
  brass(out, at + .3, [60], .55, .16);
  brass(out, at + 1.2, [67], .55, .16);
  brass(out, at + 2.1, [72, 60], .7, .12);
  brass(out, at + 3.15, [60, 64, 67, 72, 76], .02, .09);
  brass(out, at + 3.4, [60, 63, 67, 72, 75], 1.3, .09);
  for (let i = 0; i < 8; i++) {
    tone(out, at + 3.7 + i * .2, { from: pitch(i % 2 ? 43 : 48) * 1.15, to: pitch(i % 2 ? 43 : 48), gain: .5, time: .3 });
  }
  return at + 5.4;
}

/**
 * "Daisy Bell" (1892), slowing down and sinking the way HAL sings it.
 * @param {!AudioNode} out
 * @param {number} at When it starts.
 * @return {number} When it ends.
 */
function daisy(out, at) {
  const song = [[74, 3], [71, 3], [67, 3], [62, 3], [64, 1], [66, 1], [67, 1], [64, 2], [67, 1], [62, 6]];
  let beat = .26, sink = 0;
  for (const [note, beats] of song) {
    const time = beats * beat;
    for (const [type, gain] of [["square", .07], ["triangle", .2]]) {
      tone(out, at, { type, from: pitch(note - 12 - sink), to: pitch(note - 12 - sink * 1.35), cutoff: 1100, gain, attack: .03, hold: time * .6, time: time * .38 });
    }
    at += time;
    beat *= 1.07;
    sink += .28;
  }
  return at;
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

/**
 * @param {!BaseAudioContext} context
 * @return {!AudioBuffer} The sound of a large, dark hall.
 */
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
 * The sound of one visit to the game. "music" takes a key of SONGS, or null for silence. "panic" plays the last words and
 * says whether they can be heard. "update" schedules the music, so it must run on every frame.
 * @typedef {{unlock: function(), play: function(string, !Object=), music: function(?string), update: function(),
 *     panic: function(): boolean, toggle: function(): boolean, close: function(), isMuted: function(): boolean}} GameSound
 */

/**
 * @param {function()} onStart Called once the browser lets the page make sound.
 * @return {!GameSound}
 */
export function createSound(onStart) {
  let context = null, master, music, effects, room, echo, delays;
  let song = null, bus = null, next = 0, step = 0;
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

  /**
   * @param {string} name A key of EFFECTS.
   * @param {{x: (number|undefined), size: (number|undefined), strong: (boolean|undefined)}=} options Place on the screen
   *     and size from zero to one, and whether a shot does double damage.
   */
  function play(name, options = {}) {
    if (muted || !running()) return;
    const side = context.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, (options.x ?? .5) * 1.4 - .7));
    side.connect(effects);
    for (const [send, gain] of Object.entries(SENDS[name] ?? {})) side.connect(new GainNode(context, { gain })).connect(send === "room" ? room : echo);
    EFFECTS[name](side, context.currentTime, options);
  }

  /**
   * Changes the song and cuts off the last words.
   * @param {?string} name A key of SONGS, or null for silence.
   */
  function setMusic(name) {
    speaking?.stop();
    speaking = null;
    song = SONGS[name] ?? null;
    bus?.gain.setTargetAtTime(0, context.currentTime, .08);
    bus = null;
  }

  /**
   * Plays the next sixteenth note of the song.
   * @param {number} at When it starts.
   * @param {number} length Seconds.
   */
  function playStep(at, length) {
    const bar = Math.floor(step / 16) % 4, beat = step % 16, on = (/** string */ part) => part[beat] === "x";
    const chord = song.chords[bar], lead = beat % 2 === 0 && song.lead?.[bar * 8 + beat / 2];
    if (on(song.pulse)) {
      tone(bus, at, { type: "sawtooth", from: pitch(song.bass[bar] + (beat % 4 === 2 ? 12 : 0)), cutoff: 520, gain: .34, time: length * 1.5 });
    }
    tone(bus, at, { type: "square", from: pitch(chord[step % 3] + (beat % 8 > 3 ? 12 : 0)), cutoff: 1500, gain: .055, time: length * 1.8 });
    if (lead) {
      for (const detune of [-7, 7]) tone(bus, at, { type: "sawtooth", from: pitch(lead), detune, cutoff: 2300, gain: .07, attack: .015, hold: length, time: length * 1.6 });
    }
    if (on(song.kick)) tone(bus, at, { from: 150, to: 42, gain: .6, time: .16 });
    if (on(song.snare)) noise(bus, at, { filter: "bandpass", cutoff: 1900, cutoffTo: 1200, gain: .42, time: .14 });
    if (on(song.hat)) noise(bus, at, { filter: "highpass", cutoff: 8000, gain: .1, time: .035 });
  }

  /** Schedules the next moment of music. Called on every frame, so the music rests when the game does. */
  function update() {
    if (!song || !running()) return;
    const now = context.currentTime;
    if (!bus) {
      bus = context.createGain();
      bus.connect(music);
      // The echo of the effects keeps time with the music.
      if (song.tempo) setEcho(45 / song.tempo);
      step = 0;
      next = now + .05;
      if (song.intro) next = song.intro(bus, next);
    }
    if (!song.tempo) return;
    if (next < now) next = now + .02;
    const length = 15 / song.tempo;
    for (; next < now + AHEAD; next += length, step++) playStep(next, length);
  }

  /**
   * Plays the last words.
   * @return {boolean} Whether they can be heard.
   */
  function panic() {
    if (muted || !running() || !words) return false;
    speaking = context.createBufferSource();
    speaking.buffer = words;
    speaking.connect(effects);
    speaking.start();
    return true;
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
