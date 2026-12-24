// The dialog around the easter egg's game: the score and other readings, messages, and the result.
import { health } from "./asteroids-boss.mjs";
import { POWERUPS } from "./asteroids-world.mjs";

/** @import {Game} from "./asteroids-world.mjs" */

const MARKUP = `
  <div class="hud"><span class="score">0</span><span class="lives" role="img"></span><span class="powers"></span>
    <span class="silent">Click for sound</span><button class="mute" type="button"></button><button class="exit" type="button">Exit <kbd>Esc</kbd></button></div>
  <div class="banner" aria-hidden="true"></div>
  <p class="help"><span class="keys">WASD or arrows to fly. Aim with the mouse, click or Space to shoot.<br>
    No mouse? The ship aims for you.</span>
    <span class="touch">Drag anywhere to fly. The ship aims and shoots for you.</span></p>
  <div class="log" aria-hidden="true"></div>
  <div class="boss" aria-hidden="true" hidden>HAL<i></i></div>
  <div class="card" role="status"></div>`;

/**
 * "show" brings the readings up to date with the game. "clear" removes what the last round has left behind.
 * @typedef {{dialog: !HTMLDialogElement, show: function(!Game), clear: function(), announce: function(string),
 *     report: function(number, string), showResult: function(!Game, boolean), showMute: function(boolean),
 *     hideSoundHint: function()}} Hud
 */

/**
 * @param {!HTMLCanvasElement} canvas
 * @param {{restart: function(), mute: function()}} actions What the buttons do, apart from leaving.
 * @return {!Hud}
 */
export function createHud(canvas, actions) {
  const dialog = document.createElement("dialog");
  dialog.className = "game";
  dialog.tabIndex = -1;
  dialog.setAttribute("aria-label", "Asteroids");
  dialog.innerHTML = MARKUP;
  dialog.prepend(canvas);
  const [scoreText, livesText, powersText, muteButton, banner, help, card, log, bossBar] =
    [".score", ".lives", ".powers", ".mute", ".banner", ".help", ".card", ".log", ".boss"].map((s) => dialog.querySelector(s));
  // What the readings show now, since writing the same text again would still cost a layout.
  const shown = {};

  dialog.querySelector(".exit").addEventListener("click", () => dialog.close());
  muteButton.addEventListener("click", (event) => {
    actions.mute();
    // After a click, Space must shoot again rather than press the button.
    if (event.detail) dialog.focus();
  });
  // The landing page advances one project per wheel gesture unless it is handled here.
  dialog.addEventListener("wheel", (event) => event.preventDefault(), { passive: false });

  /**
   * Shows how long each power-up still lasts.
   * @param {!Game} game
   */
  function showPowers({ powers }) {
    for (const chip of [...powersText.children]) {
      if (!powers[chip.dataset.power]) chip.remove();
    }
    for (const [name, { left, color }] of Object.entries(powers)) {
      let chip = powersText.querySelector(`[data-power="${name}"]`);
      if (!chip) {
        chip = document.createElement("span");
        chip.textContent = POWERUPS[name].label;
        chip.dataset.power = name;
        chip.style.setProperty("--pc", color);
        powersText.append(chip);
      }
      chip.style.setProperty("--left", left / POWERUPS[name].time);
    }
  }

  /** @param {!Game} game */
  function show(game) {
    const { score, lives, boss } = game;
    if (shown.score !== score) scoreText.textContent = score.toLocaleString("en-US");
    if (shown.lives !== lives) {
      livesText.textContent = "▲".repeat(lives);
      livesText.setAttribute("aria-label", `Lives: ${lives}`);
    }
    Object.assign(shown, { score, lives });
    help.hidden = game.wave > 1 || game.ended;
    bossBar.hidden = !boss;
    if (boss) bossBar.style.setProperty("--left", health(boss));
    showPowers(game);
  }

  function clear() {
    log.replaceChildren();
    card.replaceChildren();
  }

  /** @param {string} text */
  function announce(text) {
    banner.textContent = text;
    banner.animate({ opacity: [0, 1, 1, 0], scale: [1.6, 1, 1, .9], letterSpacing: [".3em", "0em", "0em", "0em"] },
      { duration: 2400, easing: "ease-out" });
  }

  /**
   * Adds a line to the kernel log.
   * @param {number} time
   * @param {string} text
   */
  function report(time, text) {
    const line = document.createElement("div");
    line.textContent = `[${time.toFixed(6).padStart(12)}] ${text}`;
    log.append(line);
    if (log.children.length > 7) log.firstChild.remove();
  }

  /**
   * @param {!Game} game
   * @param {boolean} credited Whether the clip from the film has played.
   */
  function showResult({ won, score }, credited) {
    const title = document.createElement("h2"), result = document.createElement("p");
    title.textContent = won ? "Bugs fixed" : "Game over";
    const credit = document.createElement("small");
    credit.textContent = "Voice: Bill Paxton in Aliens (1986)";
    credit.hidden = !credited;
    result.textContent = `${score.toLocaleString("en-US")} points`;
    const again = document.createElement("button"), leave = document.createElement("button");
    again.className = "btn";
    leave.className = "btn secondary";
    again.type = leave.type = "button";
    again.textContent = "Play again";
    leave.textContent = "Back to the site";
    again.addEventListener("click", actions.restart);
    leave.addEventListener("click", () => dialog.close());
    const buttons = document.createElement("div");
    buttons.append(again, leave);
    card.replaceChildren(title, result, buttons, credit);
    // Wait out the last frantic presses of Space, so they don't skip the score.
    setTimeout(() => again.focus(), 700);
  }

  /** @param {boolean} muted */
  function showMute(muted) {
    muteButton.innerHTML = `${muted ? "Unmute" : "Mute"} <kbd>M</kbd>`;
  }

  const hideSoundHint = () => dialog.querySelector(".silent")?.remove();
  return { dialog, show, clear, announce, report, showResult, showMute, hideSoundHint };
}
