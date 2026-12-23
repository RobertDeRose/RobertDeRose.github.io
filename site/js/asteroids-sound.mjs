// The game's sound effects and music. Everything is synthesized, so there are no audio files to
// download. Browsers keep a page silent until the first click, tap or key press.

const VOLUME = .6, MUSIC = .5, EFFECTS_VOLUME = 1.5;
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
// Voices that suit the last words, best first. Others sound too calm or need a server.
const VOICES = ["Alex", "Evan", "Nathan", "Aaron", "Tom", "Reed", "Rocko", "Eddy", "Daniel", "Microsoft Guy", "Microsoft Mark", "Microsoft David", "Fred"];

/** @param {number} note @return {number} Frequency. */
const pitch = (note) => 440 * 2 ** ((note - 69) / 12);

/** Fades a note in, holds it, and lets it die away. */
function shape(param, at, { gain, attack = .004, hold = 0, time }) {
  param.setValueAtTime(.0001, at);
  param.linearRampToValueAtTime(gain, at + attack);
  param.setValueAtTime(gain, at + attack + hold);
  const end = at + attack + hold + time;
  param.exponentialRampToValueAtTime(gain * .02, end);
  param.linearRampToValueAtTime(0, end + .01);
  return end + .01;
}

/** Plays an oscillator that glides between two frequencies, through a low-pass filter if there is a cutoff. */
function tone(out, at, { type = "sine", from, to = from, detune = 0, cutoff, ...envelope }) {
  const { context } = out, source = context.createOscillator(), level = context.createGain();
  source.type = type;
  source.detune.value = detune;
  source.frequency.setValueAtTime(from, at);
  const end = shape(level.gain, at, envelope);
  source.frequency.exponentialRampToValueAtTime(to, end);
  if (cutoff) {
    const filter = context.createBiquadFilter();
    filter.frequency.value = cutoff;
    source.connect(filter).connect(level);
  } else {
    source.connect(level);
  }
  level.connect(out);
  source.start(at);
  source.stop(end);
}

const noises = new WeakMap();

/** Plays noise through a filter that glides between two frequencies. */
function noise(out, at, { type = "lowpass", from, to = from, q = .7, ...envelope }) {
  const { context } = out, source = context.createBufferSource(), filter = context.createBiquadFilter(), level = context.createGain();
  if (!noises.has(context)) {
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    buffer.getChannelData(0).forEach((_, i, data) => { data[i] = Math.random() * 2 - 1; });
    noises.set(context, buffer);
  }
  source.buffer = noises.get(context);
  source.loop = true;
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  const end = shape(level.gain, at, envelope);
  filter.frequency.exponentialRampToValueAtTime(to, end);
  source.connect(filter).connect(level).connect(out);
  source.start(at, Math.random());
  source.stop(end);
}

/** Plays a chord on three slightly detuned saws per note. */
function brass(out, at, notes, hold, gain) {
  for (const note of notes) {
    for (const detune of [-9, 0, 8]) tone(out, at, { type: "sawtooth", from: pitch(note), detune, cutoff: 1900, gain, attack: .05, hold, time: .35 });
  }
}

/** The sunrise from Strauss's "Also sprach Zarathustra" (1896). @return {number} When it ends. */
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

/** "Daisy Bell" (1892), slowing down and sinking the way HAL sings it. @return {number} When it ends. */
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

const EFFECTS = {
  laser(out, at, { strong }) {
    tone(out, at, { type: "square", from: strong ? 1100 : 1700, to: strong ? 110 : 240, cutoff: 3200, gain: .18, time: strong ? .16 : .11 });
  },
  hit(out, at) {
    noise(out, at, { type: "bandpass", from: 2600, to: 900, gain: .4, time: .06 });
    tone(out, at, { type: "triangle", from: 340, to: 150, gain: .2, time: .07 });
  },
  boom(out, at, { size }) {
    noise(out, at, { from: 2600, to: 70, gain: .3 + size * .4, time: .3 + size * .9 });
    tone(out, at, { from: 130, to: 32, gain: .35 + size * .4, time: .25 + size * .6 });
  },
  lost(out, at) {
    EFFECTS.boom(out, at, { size: 1 });
    tone(out, at, { type: "sawtooth", from: 700, to: 38, cutoff: 1500, gain: .22, time: 1.1 });
  },
  launch(out, at) {
    tone(out, at, { type: "triangle", from: 160, to: 900, gain: .14, attack: .05, time: .4 });
  },
  power(out, at) {
    [69, 73, 76, 81].forEach((note, i) => tone(out, at + i * .06, { type: "triangle", from: pitch(note), gain: .2, time: .22 }));
  },
  life(out, at) {
    [64, 67, 76, 72, 74, 79].forEach((note, i) => tone(out, at + i * .085, { type: "square", from: pitch(note), cutoff: 3000, gain: .09, time: .16 }));
  },
  dive(out, at) {
    tone(out, at, { type: "sawtooth", from: 1300, to: 260, cutoff: 1800, gain: .16, attack: .03, time: .6 });
  },
  door(out, at) {
    noise(out, at, { type: "bandpass", from: 220, to: 900, q: 9, gain: .55, attack: .1, time: .7 });
    tone(out, at, { type: "sawtooth", from: 48, to: 82, cutoff: 420, gain: .2, attack: .1, time: .6 });
  },
  bug(out, at) {
    for (let i = 0; i < 6; i++) {
      tone(out, at + i * .045, { type: "square", from: 1500 + Math.random() * 1400, to: 700, cutoff: 4200, gain: .11, time: .03 });
    }
  },
  error(out, at) {
    for (const wait of [0, .16]) tone(out, at + wait, { type: "square", from: 139, cutoff: 1400, gain: .16, hold: .07, time: .04 });
  },
  alarm(out, at) {
    for (const wait of [0, .3, .6]) tone(out, at + wait, { type: "sawtooth", from: 415, to: 311, cutoff: 1300, gain: .1, hold: .08, time: .12 });
  },
  slam(out, at) {
    noise(out, at, { from: 900, to: 50, gain: .8, time: .5 });
    tone(out, at, { from: 95, to: 28, gain: .8, time: .5 });
  },
  glitch(out, at) {
    for (let i = 0; i < 7; i++) {
      tone(out, at + i * .035, { type: "square", from: 120 * 2 ** (Math.random() * 4), cutoff: 3500, gain: .06, hold: .02, time: .012 });
    }
  },
  eye(out, at) {
    tone(out, at, { from: 1240, to: 1180, gain: .2, time: .16 });
    tone(out, at, { from: 1873, to: 1790, gain: .1, time: .1 });
  },
};

// The choice lasts until the page reloads.
let muted = false;

/** @return {!Object} The sound of one visit to the game. */
export function createSound() {
  let context = null, master, music, effects;
  let song = null, bus = null, next = 0, step = 0;
  const { speechSynthesis } = globalThis;
  // Some browsers load their voices only once someone asks for them.
  speechSynthesis?.getVoices();

  const running = () => context?.state === "running";

  /** Turns the sound on. Browsers allow that only while they handle a click, a tap or a key press. */
  function unlock() {
    if (!context) {
      try {
        context = new AudioContext();
      } catch {
        return;
      }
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
    }
    if (context.state !== "running" && context.state !== "closed") context.resume().catch(() => {});
  }

  /** @param {string} name @param {{x: (number|undefined), size: (number|undefined), strong: (boolean|undefined)}=} options x runs from 0 to 1. */
  function play(name, options = {}) {
    if (muted || !running()) return;
    const side = context.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, (options.x ?? .5) * 1.4 - .7));
    side.connect(effects);
    EFFECTS[name](side, context.currentTime, options);
  }

  /** Changes the song and cuts off the last words. @param {?string} name A key of SONGS, or null for silence. */
  function setMusic(name) {
    speechSynthesis?.cancel();
    song = SONGS[name] ?? null;
    bus?.gain.setTargetAtTime(0, context.currentTime, .08);
    bus = null;
  }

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
    if (on(song.snare)) noise(bus, at, { type: "bandpass", from: 1900, to: 1200, gain: .42, time: .14 });
    if (on(song.hat)) noise(bus, at, { type: "highpass", from: 8000, gain: .1, time: .035 });
  }

  /** Schedules the next moment of music. Called on every frame, so the music rests when the game does. */
  function update() {
    if (!song || !running()) return;
    const now = context.currentTime;
    if (!bus) {
      bus = context.createGain();
      bus.connect(music);
      step = 0;
      next = now + .05;
      if (song.intro) next = song.intro(bus, next);
    }
    if (!song.tempo) return;
    if (next < now) next = now + .02;
    const length = 15 / song.tempo;
    for (; next < now + AHEAD; next += length, step++) playStep(next, length);
  }

  /** The browser's own voice loses its nerve. */
  function panic() {
    if (muted || !running() || !speechSynthesis) return;
    const voices = speechSynthesis.getVoices().filter((voice) => voice.localService && voice.lang.startsWith("en"));
    const voice = VOICES.map((name) => voices.find((option) => option.name.startsWith(name))).find(Boolean);
    ["Game over, man!", "Game over!"].forEach((line, i) => {
      const words = new SpeechSynthesisUtterance(line);
      if (voice) words.voice = voice;
      words.lang = voice?.lang ?? "en-US";
      words.rate = 1.15 + i * .1;
      words.pitch = 1.3 + i * .35;
      speechSynthesis.speak(words);
    });
  }

  /** @return {boolean} Whether the sound is off now. */
  function toggle() {
    muted = !muted;
    if (muted) speechSynthesis?.cancel();
    if (context) master.gain.setTargetAtTime(muted ? 0 : VOLUME, context.currentTime, .02);
    return muted;
  }

  function close() {
    speechSynthesis?.cancel();
    context?.close();
  }

  if (navigator.userActivation?.hasBeenActive) unlock();
  return { unlock, play, music: setMusic, update, panic, toggle, close, isMuted: () => muted };
}
