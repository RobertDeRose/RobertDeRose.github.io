// The homepage easter egg: Asteroids, played with the pieces of the page. The portrait is the
// ship. The name's letters are the first wave and the project tiles are the second. Broken
// tiles release their titles as power-ups, and so do other enemies. The letters return to dive
// at the ship in the second wave. The Monolith comes last, with
// HAL's eye at the top. It sheds bugs and errors while the arena has a kernel panic.
//
// This module prepares the game and runs it over the page. The rules are in asteroids-rules.mjs.
import { EYE_Y, MODULE, MODULES } from "./asteroids-boss.mjs";
import { createControls, listen } from "./asteroids-controls.mjs";
import { createHud } from "./asteroids-hud.mjs";
import { skipToBoss, start, step } from "./asteroids-rules.mjs";
import { createScene } from "./asteroids-scene.mjs";
import { createSound } from "./asteroids-sound.mjs";
import { PANIC, POWERUPS, createGame, resize } from "./asteroids-world.mjs";
import { capHeight } from "./glyphs.mjs";
import projects from "./projects.mjs";

/** @import {GameView} from "./asteroids-scene.mjs" */
/** @import {Look} from "./asteroids-world.mjs" */

const FG = "#eef2fa";

/**
 * Waits until an image has loaded or failed, since textures are painted only once. Rejects if it hangs.
 * @param {!HTMLImageElement} image
 * @return {(boolean|!Promise)}
 */
const settled = (image) => image.complete || new Promise((resolve, reject) => {
  for (const type of ["load", "error"]) image.addEventListener(type, resolve, { once: true });
  setTimeout(() => reject(new Error("An image took too long to load")), 10000);
});

/**
 * Prepares the game while the name shakes. Rejects if the browser cannot run it.
 * @param {!Array<!Element>} letters Letters of the name.
 * @param {!Array<string>} colors Section colors.
 * @param {function()} onLost Called when the graphics context is lost. The starter is useless then.
 * @param {function(): boolean} wanted Whether someone still waits for the game. If not, this rejects before it takes up
 *     the graphics card.
 * @return {!Promise<function(!AbortSignal): !Promise<void>>} Starts a game over the page and
 *     resolves once the player leaves. Aborting closes it immediately.
 */
export async function load(letters, colors, onLost, wanted) {
  const font = getComputedStyle(letters[0]).fontFamily;
  const portrait = document.querySelector(".hex.me"), pictures = document.querySelectorAll(".comb button img");
  const names = Object.keys(POWERUPS);
  const tiles = projects.map((project, i) => {
    const power = POWERUPS[project.powerup] ? project.powerup : names[i % names.length];
    return { ...project, picture: pictures[i], power, powerup: POWERUPS[power] };
  });
  const face = portrait.querySelector("img");
  await Promise.all([face, ...pictures].map(settled));
  if (!wanted()) throw new Error("Nobody waits for the game");
  const view = await createScene(tiles, face, font, { modules: MODULES, eye: -EYE_Y, ...MODULE }, PANIC, onLost);
  return (signal) => play(letters, colors, signal, view, tiles, portrait);
}

/**
 * @param {!Element} letter
 * @param {string} accent Color of the initial.
 * @return {!Look} The letter as an enemy that starts where the page shows it.
 */
function measure(letter, accent) {
  const box = letter.getBoundingClientRect(), word = letter.parentElement;
  const initial = Boolean(letter.closest(".initial"));
  return {
    text: letter.textContent.toUpperCase(),
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
    r: parseFloat(getComputedStyle(letter).fontSize) * capHeight / 2,
    color: initial ? accent : FG,
    outline: Boolean(letter.closest(".outline")),
    size: initial ? 1.5 : 1,
    stretch: initial ? .7 : 1,
    word: [...word.parentElement.children].indexOf(word),
  };
}

/**
 * Runs one visit to the game.
 * @param {!Array<!Element>} letters Letters of the name.
 * @param {!Array<string>} colors Section colors.
 * @param {!AbortSignal} signal Closes the game immediately.
 * @param {!GameView} view
 * @param {!Array<!Look>} tiles Projects with their picture and power-up.
 * @param {!Element} portrait Where the ship starts.
 * @return {!Promise<void>} Resolves once the player leaves.
 */
function play(letters, colors, signal, view, tiles, portrait) {
  const seat = portrait.getBoundingClientRect(), glyphs = letters.map((letter) => measure(letter, colors[0]));
  const controls = createControls(), hud = createHud(view.canvas, { restart, mute }), { dialog } = hud;
  const sound = createSound(hud.hideSoundHint);
  const game = createGame(glyphs, tiles, colors, controls, {
    play: sound.play, music: sound.music, announce: hud.announce,
    report: (text) => hud.report(game.time, text),
    end: () => hud.showResult(game, !game.won && sound.panic()),
  });
  let raf = 0, last = 0;

  function mute() {
    sound.toggle();
    hud.showMute(sound.isMuted());
  }

  function restart() {
    hud.clear();
    start(game);
    dialog.focus();
  }

  function fit() {
    resize(game, innerWidth, innerHeight);
    view.resize(game.W, game.H);
  }

  /** @param {number} now */
  function frame(now) {
    const elapsed = Math.max(0, now - last) / 1000;
    last = now;
    try {
      controls.target = view.locate(controls.x, controls.y);
      // Slow frames take several small steps. A suspended tab must not teleport anything.
      for (let left = Math.min(.1, elapsed); left > 0; left -= 1 / 60) step(game, Math.min(1 / 60, left));
      hud.show(game);
      view.render(game, elapsed);
      game.blast = null;
      sound.update();
    } catch (error) {
      // The page would stay hidden behind a game that stands still.
      console.error(error);
      dialog.close();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  return new Promise((resolve) => {
    const listeners = new AbortController(), focused = document.activeElement;
    const options = { signal: listeners.signal };
    function finish() {
      if (options.signal.aborted) return;
      listeners.abort();
      cancelAnimationFrame(raf);
      sound.close();
      document.documentElement.classList.remove("playing");
      dialog.remove();
      focused?.focus({ preventScroll: true });
      resolve();
    }
    signal.addEventListener("abort", finish, options);
    view.canvas.addEventListener("webglcontextlost", finish, options);
    dialog.addEventListener("close", finish, options);
    for (const type of ["keydown", "pointerdown", "pointerup", "touchend"]) addEventListener(type, sound.unlock, options);
    listen(controls, window, { cheat: () => skipToBoss(game), mute }, options.signal);
    addEventListener("resize", fit, options);

    try {
      document.body.append(dialog);
      document.documentElement.classList.add("playing");
      dialog.showModal();
      hud.showMute(sound.isMuted());
      fit();
      view.center();
      restart();
    } catch {
      // The page would stay hidden behind a game that never opened.
      finish();
      return;
    }
    // The portrait leaves its place on the page to become the ship.
    Object.assign(game.ship, {
      x: Math.min(game.W, Math.max(0, seat.left + seat.width / 2)),
      y: Math.min(game.H, Math.max(0, seat.top + seat.height / 2)),
      r: seat.height / 2,
    });
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });
}
