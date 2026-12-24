// The homepage easter egg: Asteroids, played with the pieces of the page. The portrait is the
// ship. The name's letters are the first wave and the project tiles are the second. Broken
// tiles release their titles as power-ups, and so do other enemies. The letters return to dive
// at the ship in the second wave. The Monolith comes last, with
// HAL's eye at the top. It sheds bugs and errors while the arena has a kernel panic.
import { EYE, createScene } from "./asteroids-scene.mjs";
import { createSound } from "./asteroids-sound.mjs";
import { capHeight } from "./glyphs.mjs";
import projects from "./projects.mjs";

/** @import {GameView} from "./asteroids-scene.mjs" */

const TAU = Math.PI * 2;
const LIVES = 3, MAX_LIVES = 5, CHEAT_LIVES = 3, EYE_HP = 35, MODULE_HP = 6, SHIP_SIZE = 46;
// Seconds between laser pulses. In the first wave every third letter holds a power-up.
const RELOAD = .14, LETTERS_PER_POWERUP = 3;
// Pixels per second at normal size, and how fast enemies move in slow time.
const SHIP_SPEED = 480, PULSE_SPEED = 1150, SLOW = .35;
// Seconds that a new ship is safe, and that the mouse must rest before the ship aims by itself.
const START_SHIELD = 6, MOUSE_REST = 3;
const FG = "#eef2fa", RED = "#ff2438", PANIC = "#c026ff";
// The Monolith is a slab in the proportions 1:4:9, one unit wide. HAL's eye sits in the top part.
// Ten memory modules, two across, make up the rest. Losing half of them exposes the eye.
const MODULE = { width: .5, height: .35 }, EYE_Y = -.875;
const MODULES = ["auth", "users", "mail", "billing", "legacy", "cron", "do-not-touch", "queue", "tmp_final", "db"]
  .map((name, i) => ({ name, x: (i % 2 - .5) * MODULE.width, y: -.45 + Math.floor(i / 2) * MODULE.height }));
const BUG = { kind: "bug", color: "#b4ff1f" };
const SERVICE = { kind: "service", color: "#7f9dff", wide: 1 };
const ERRORS = ["SEGFAULT", "OUT OF MEMORY", "STACK OVERFLOW", "NULL POINTER", "DEADLOCK", "I'M SORRY, DAVE"]
  .map((message) => ({ kind: "error", color: PANIC, wide: 2.6, message }));
// A project picks one by name in projects.json. Those with a time wear off.
const POWERUPS = {
  life: { label: "+1 life" },
  stasis: { label: "Slow time", time: 9 },
  overclock: { label: "Double damage", time: 12 },
  multi: { label: "Triple laser", time: 12 },
  shield: { label: "Shield", time: 8 },
};
const KEYS = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", Space: "fire",
};
// The Contra code skips to the boss during the first two waves and adds lives.
const CHEAT = "ArrowUp ArrowUp ArrowDown ArrowDown ArrowLeft ArrowRight ArrowLeft ArrowRight KeyB KeyA".split(" ");
// Unused by the game, but they would scroll the page behind it.
const SCROLL_KEYS = ["PageUp", "PageDown", "Home", "End"];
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

/** @param {number} spread */
const jitter = (spread) => (Math.random() - .5) * spread;
/** @param {!Array} list */
const pick = (list) => list[Math.floor(Math.random() * list.length)];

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
 * Runs one visit to the game.
 * @param {!Array<!Element>} letters Letters of the name.
 * @param {!Array<string>} colors Section colors.
 * @param {!AbortSignal} signal Closes the game immediately.
 * @param {!GameView} view
 * @param {!Array<!Object>} tiles Projects with their picture and power-up.
 * @param {!Element} portrait Where the ship starts.
 * @return {!Promise<void>} Resolves once the player leaves.
 */
function play(letters, colors, signal, view, tiles, portrait) {
  const dialog = document.createElement("dialog");
  dialog.className = "game";
  dialog.tabIndex = -1;
  dialog.setAttribute("aria-label", "Asteroids");
  dialog.innerHTML = MARKUP;
  dialog.prepend(view.canvas);
  const [scoreText, livesText, powersText, muteButton, banner, help, card, log, bossBar] =
    [".score", ".lives", ".powers", ".mute", ".banner", ".help", ".card", ".log", ".boss"].map((s) => dialog.querySelector(s));

  // Everything starts where the page shows it.
  const glyphs = letters.map((letter) => {
    const box = letter.getBoundingClientRect();
    const initial = Boolean(letter.closest(".initial"));
    return {
      text: letter.textContent.toUpperCase(),
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
      r: parseFloat(getComputedStyle(letter).fontSize) * capHeight / 2,
      color: initial ? colors[0] : FG,
      outline: Boolean(letter.closest(".outline")),
      size: initial ? 1.5 : 1,
      stretch: initial ? .7 : 1,
      word: [...letter.parentElement.parentElement.children].indexOf(letter.parentElement),
    };
  });
  const seat = portrait.getBoundingClientRect();
  const sound = createSound(() => dialog.querySelector(".silent")?.remove());

  let W = 0, H = 0, unit = 1;
  let ship, boss, rocks, pickups, sparks, ripples, pulses, hits, powers, blast, tint;
  let deck, broken, diveClock, hazards, glitch;
  let score, lives, wave, over, won, ended, pause, time = 0;
  let raf = 0, last = 0;
  const held = new Set();
  let typed = [];
  // A finger or pen drags the ship. The pull is how far the ship still has to follow it.
  const pointer = { x: 0, y: 0, down: false, rest: Infinity, touch: false, dragging: false, pull: { x: 0, y: 0 } };

  function resize() {
    const oldW = W || innerWidth, oldH = H || innerHeight;
    // A window can shrink to nothing, but everything must find its place again when it grows.
    W = Math.max(1, innerWidth);
    H = Math.max(1, innerHeight);
    unit = Math.max(.6, Math.min(1.15, Math.min(W, H) / 800));
    for (const thing of [ship, boss, ...(rocks ?? []), ...(pickups ?? [])]) {
      if (thing) { thing.x *= W / oldW; thing.y *= H / oldH; }
    }
    view.resize(W, H);
  }

  function showStatus() {
    scoreText.textContent = score.toLocaleString("en-US");
    livesText.textContent = "▲".repeat(lives);
    livesText.setAttribute("aria-label", `Lives: ${lives}`);
  }

  function showMute() {
    muteButton.innerHTML = `${sound.isMuted() ? "Unmute" : "Mute"} <kbd>M</kbd>`;
  }

  function toggleMute() {
    sound.toggle();
    showMute();
  }

  /** @param {number} points Ignored once the result is on screen. */
  function award(points) {
    if (ended) return;
    score += points;
    showStatus();
  }

  /** Shows how long each power-up still lasts. */
  function showPowers() {
    for (const chip of [...powersText.children]) {
      const { power } = chip.dataset;
      if (powers[power]) chip.style.setProperty("--left", powers[power] / POWERUPS[power].time);
      else chip.remove();
    }
  }

  /** @param {string} text */
  function announce(text) {
    banner.textContent = text;
    banner.animate({ opacity: [0, 1, 1, 0], scale: [1.6, 1, 1, .9], letterSpacing: [".3em", "0em", "0em", "0em"] },
      { duration: 2400, easing: "ease-out" });
  }

  /**
   * Adds a line to the kernel log.
   * @param {string} text
   */
  function report(text) {
    const line = document.createElement("div");
    line.textContent = `[${time.toFixed(6).padStart(12)}] ${text}`;
    log.append(line);
    if (log.children.length > 7) log.firstChild.remove();
  }

  /**
   * Sends a wave across the floor.
   * @param {number} x
   * @param {number} y
   * @param {string} color
   * @param {number} speed One is 420 pixels per second.
   */
  function ripple(x, y, color, speed) {
    ripples.push({ x, y, t: 0, color, speed: speed * 420 });
  }

  function launchShip() {
    ship = { x: W / 2, y: H * .75, vx: 0, vy: 0, a: -Math.PI / 2, r: 4, goal: SHIP_SIZE * unit, shield: START_SHIELD, reload: 0, flash: 0, target: null };
    pointer.pull = { x: 0, y: 0 };
  }

  /**
   * Rocks start fast and slow to their cruising speed. Their radius eases to its goal.
   * @param {!Object} look Glyph or tile to draw.
   * @param {!Object} state Overrides for the initial position, speed and size.
   */
  function addRock(look, state) {
    rocks.push({ look, a: 0, va: 1 + Math.random() * 1.2, hp: 1, heat: 0, big: false, z: 0, far: 0, inside: false, steps: 0, clock: 0, cruise: (60 + Math.random() * 65) * unit, ...state });
  }

  /**
   * Makes a bug stop to aim, then lunge. It turns well while it aims, but hardly during the lunge.
   * @param {!Object} bug
   * @param {number} dt
   */
  function crawl(bug, dt) {
    bug.steps += Math.hypot(bug.vx, bug.vy) * dt / bug.r;
    if (!boss) bug.side = 0;
    if (bug.side) {
      // It walks out of the backdoor first. The slab is turned, so its side is closer than its middle.
      const out = Math.abs(bug.x - boss.x);
      bug.z = out * .35 - 5 * unit;
      bug.inside = out < boss.r / 2;
      if (out < boss.r / 2 + bug.r) return;
      Object.assign(bug, { side: 0, dashing: false, clock: .5 });
    }
    // Then it comes closer.
    bug.z += (55 - bug.z) * (1 - Math.exp(-2.6 * dt));
    bug.far *= Math.exp(-2.6 * dt);
    bug.inside = bug.z < 0;
    if ((bug.clock -= dt) <= 0) {
      bug.dashing = !bug.dashing;
      bug.clock = bug.dashing ? .7 + Math.random() * .5 : .4 + Math.random() * .3;
    }
    bug.chase = bug.dashing ? .9 : 5;
  }

  /**
   * @param {!Object} look Letter.
   * @return {{x: number, y: number, r: number}} Where it belongs when the name lines up across the top.
   */
  function formation(look) {
    const last = glyphs.length - 1 + glyphs[glyphs.length - 1].word;
    const gap = Math.min(64 * unit, W * .86 / last);
    return {
      x: W / 2 + (glyphs.indexOf(look) + look.word - last / 2) * gap + Math.sin(time * .8) * W * .03,
      y: Math.max(130, H * .2) + Math.sin(time * 2 + look.x * .02) * 8 * unit,
      r: Math.min(34 * unit, gap * .72),
    };
  }

  /** Brings the letters back in formation, ready to dive. */
  function musterName() {
    diveClock = 2.6;
    for (const look of glyphs) {
      const { x, r } = formation(look);
      addRock(look, { x, y: -r * 2 - Math.random() * 160 * unit, vx: 0, vy: 0, a: 4 + Math.random() * 3, r, goal: r,
        hp: 2, big: true, waiting: true, warning: 0 });
    }
  }

  /**
   * Keeps a letter in line until its warning glow ends, then throws it at the ship.
   * @param {!Object} rock
   * @param {number} dt
   */
  function holdFormation(rock, dt) {
    const place = formation(rock.look), ease = 1 - Math.exp(-3 * dt);
    rock.x += (place.x - rock.x) * ease;
    rock.y += (place.y - rock.y) * ease;
    rock.a *= 1 - ease;
    rock.heat = Math.max(0, rock.heat - dt * 3);
    if (!rock.warning) return;
    rock.heat = 1;
    rock.x += jitter(7) * unit;
    rock.warning = Math.max(0, rock.warning - dt);
    if (rock.warning) return;
    sound.play("dive", { x: rock.x / W });
    const angle = Math.atan2((ship?.y ?? H) - rock.y, (ship?.x ?? W / 2) - rock.x);
    Object.assign(rock, { waiting: false, hunt: 1.5, vx: Math.cos(angle) * 720 * unit, vy: Math.sin(angle) * 720 * unit,
      cruise: 460 * unit, goal: 38 * unit * rock.look.size });
  }

  /**
   * Picks the next letter to dive. Fewer letters dive faster.
   * @param {number} dt
   */
  function stepDives(dt) {
    const waiting = rocks.filter((rock) => rock.waiting && !rock.warning);
    if (!waiting.length || !ship || (diveClock -= dt) > 0) return;
    pick(waiting).warning = .7;
    diveClock = .7 + waiting.length * .08;
  }

  function startWave() {
    wave++;
    if (wave === 2 && !tiles.length) wave++;
    if (wave > 1) {
      help.hidden = true;
      // The bonus only refills. Lives from power-ups and the cheat code stay.
      if (lives < LIVES) lives++;
      showStatus();
    }
    sound.music(["letters", "dive", "boss"][wave - 1]);
    if (wave === 1) {
      const cx = glyphs.reduce((sum, g) => sum + g.x, 0) / glyphs.length;
      const cy = glyphs.reduce((sum, g) => sum + g.y, 0) / glyphs.length;
      for (const g of glyphs) {
        const angle = Math.atan2(g.y - cy, g.x - cx) + jitter(1), speed = (500 + Math.random() * 500) * unit;
        addRock(g, { x: g.x, y: g.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          r: g.r, goal: 38 * unit * g.size, hp: 2, big: true });
      }
    } else if (wave === 2) {
      announce("Second wave");
      musterName();
      tiles.forEach((tile, i) => {
        // Spread the tiles around an ellipse just outside the screen.
        const angle = TAU * i / tiles.length + jitter(.5), r = 60 * unit;
        addRock(tile, { x: W / 2 + Math.cos(angle) * (W / 2 + r), y: H / 2 + Math.sin(angle) * (H / 2 + r),
          vx: -Math.cos(angle) * 160 * unit, vy: -Math.sin(angle) * 160 * unit, r, goal: r, hp: 4, big: true });
      });
    } else {
      announce("Kernel panic");
      tint = PANIC;
      glitch = 1;
      const r = Math.max(120 * unit, 86);
      boss = { x: W / 2, y: -r * 1.3, r, hp: EYE_HP, blocks: MODULES.map((module) => ({ ...module, hp: MODULE_HP, heat: 0 })),
        exposed: false, clock: 3, turn: 0, heat: 0, hurt: 0, door: null };
      bossBar.hidden = false;
      showBoss();
      report("Kernel panic - not syncing: legacy monolith");
      report("hal: good evening. I am watching you.");
    }
  }

  function skipToBoss() {
    if (over || boss) return;
    lives += CHEAT_LIVES;
    rocks = [];
    wave = 2;
    startWave();
  }

  function start() {
    rocks = []; pickups = []; sparks = []; ripples = []; pulses = []; hits = []; deck = []; hazards = [];
    broken = glitch = 0;
    bossBar.hidden = true;
    log.replaceChildren();
    powers = {};
    boss = blast = null;
    powersText.replaceChildren();
    score = wave = pause = 0;
    lives = LIVES;
    over = won = ended = false;
    help.hidden = false;
    card.replaceChildren();
    showStatus();
    tint = colors[0];
    launchShip();
    startWave();
    dialog.focus();
  }

  /** Shows the result. The last ship's laser can still win after the ship is gone. */
  function end() {
    ended = true;
    const title = document.createElement("h2"), result = document.createElement("p");
    title.textContent = won ? "Bugs fixed" : "Game over";
    if (won) sound.music("won");
    const credit = document.createElement("small");
    credit.textContent = "Voice: Bill Paxton in Aliens (1986)";
    credit.hidden = won || !sound.panic();
    result.textContent = `${score.toLocaleString("en-US")} points`;
    const again = document.createElement("button"), leave = document.createElement("button");
    again.className = "btn";
    leave.className = "btn secondary";
    again.type = leave.type = "button";
    again.textContent = "Play again";
    leave.textContent = "Back to the site";
    again.addEventListener("click", start);
    leave.addEventListener("click", () => dialog.close());
    const actions = document.createElement("div");
    actions.append(again, leave);
    help.hidden = true;
    card.replaceChildren(title, result, actions, credit);
    // Wait out the last frantic presses of Space, so they don't skip the score.
    setTimeout(() => again.focus(), 700);
  }

  /**
   * Throws sparks outward from a point.
   * @param {number} x
   * @param {number} y
   * @param {string} color
   * @param {number} count
   * @param {number} speed Of the fastest spark, in pixels per second at normal size.
   */
  function burst(x, y, color, count, speed) {
    for (let i = 0; i < count && sparks.length < 500; i++) {
      const angle = Math.random() * TAU, v = Math.random() * speed * unit;
      sparks.push({ x, y, z: 0, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, vz: jitter(speed) * unit,
        color, size: (2 + Math.random() * 5) * unit, life: .4 + Math.random() * .7 });
    }
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {string} color
   * @param {number} size Zero to one.
   */
  function explode(x, y, color, size) {
    burst(x, y, color, 14 + size * 50, 300 + size * 500);
    ripple(x, y, color, 1 + size);
    blast = { x, y, color, size };
  }

  /** @return {!Object} Next project from a shuffled deck, so every title gets its turn. */
  function nextTitle() {
    if (!deck.length) deck = tiles.map((tile) => [Math.random(), tile]).sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
    return deck.pop();
  }

  /**
   * Releases a project's title.
   * @param {!Object} look Project.
   * @param {number} x
   * @param {number} y
   */
  function release(look, x, y) {
    pickups.push({ look, powerup: true, x, y, vx: jitter(80) * unit, vy: jitter(80) * unit, r: 62 * unit, life: 13 });
  }

  /** @param {!Object} pickup Title that the ship has touched. */
  function collect({ look, x, y }) {
    const { label, time: duration } = look.powerup;
    sound.play(duration ? "power" : "life");
    explode(x, y, look.color, .4);
    award(250);
    announce(label);
    if (!duration) {
      if (lives < MAX_LIVES) lives++;
      showStatus();
      return;
    }
    if (!powers[look.power]) {
      const chip = document.createElement("span");
      chip.textContent = label;
      chip.dataset.power = look.power;
      chip.style.setProperty("--pc", look.color);
      powersText.append(chip);
    }
    powers[look.power] = duration;
  }

  /**
   * @param {!Object} rock Rock in the laser.
   * @param {number} power
   */
  function damage(rock, power) {
    const { look, x, y } = rock;
    rock.heat = 1;
    rock.hp -= power;
    if (rock.hp > 0) {
      sound.play("hit", { x: x / W });
      return;
    }
    sound.play("boom", { x: x / W, size: rock.big ? .45 : .15 });
    rocks.splice(rocks.indexOf(rock), 1);
    award(rock.big ? 50 : 100);
    explode(x, y, look.color, rock.big ? .45 : .15);
    if (!rock.big) return;
    if (look.powerup) release(look, x, y);
    else if (wave === 1 && tiles.length && ++broken % LETTERS_PER_POWERUP === 0) release(nextTitle(), x, y);
    const pieces = look.powerup ? 3 : 2, turn = Math.random() * TAU;
    for (let i = 0; i < pieces; i++) {
      const angle = turn + TAU * i / pieces;
      addRock(look, { x, y, vx: Math.cos(angle) * 280 * unit, vy: Math.sin(angle) * 280 * unit, a: rock.a,
        r: rock.r * .7, goal: (look === BUG ? 17 : 24) * unit, cruise: (100 + Math.random() * 80) * unit });
    }
  }

  function loseShip() {
    explode(ship.x, ship.y, RED, 1);
    sound.play("lost", { x: ship.x / W });
    ship = null;
    lives--;
    showStatus();
    pause = 1.4;
    over = !lives;
    if (over) sound.music(null);
  }

  function showBoss() {
    const left = boss ? boss.hp + boss.blocks.reduce((sum, block) => sum + Math.max(0, block.hp), 0) : 0;
    bossBar.style.setProperty("--left", left / (EYE_HP + MODULES.length * MODULE_HP));
  }

  /**
   * Adds a bug, unless there are enough. A big one splits when shot.
   * @param {number} x
   * @param {number} y
   * @param {boolean} big
   * @param {number=} side Side of the Monolith that it walks out of, or zero to climb up where it is.
   */
  function hatch(x, y, big, side = 0) {
    if (rocks.length >= 7) return;
    const goal = (big ? 30 : 20) * unit, angle = side ? Math.atan2(0, side) : Math.random() * TAU, speed = (side ? 110 : 30) * unit;
    addRock(BUG, { x, y, z: -45 * unit, far: 1, inside: true, side, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: goal * .5, goal,
      hp: big ? 4 : 1, big, dashing: Boolean(side), clock: .6, cruise: (big ? 100 : 135) * unit });
    sound.play("bug", { x: x / W });
    report(`BUG: unable to handle request at ${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}`);
  }

  /** Opens a door in the side of the slab that has more room. @param {!Array<boolean>} bugs Whether each one is big. */
  function openBackdoor(bugs) {
    if (boss.door || rocks.length >= 7) return;
    const side = boss.x < W / 2 ? 1 : -1;
    const module = pick(boss.blocks.filter((block) => block.hp > 0 && block.x * side > 0));
    boss.door = { side, module, y: module?.y ?? EYE_Y, open: 0, clock: 0, bugs };
    sound.play("door", { x: boss.x / W });
    report("backdoor: listening on port 31337");
  }

  /** Lets the bugs out one after another, then closes the door. @param {number} dt */
  function stepBackdoor(dt) {
    const { door } = boss;
    door.clock += dt;
    if (door.bugs.length && door.clock > .5) {
      door.clock = 0;
      hatch(boss.x, boss.y + door.y * boss.r, door.bugs.shift(), door.side);
    }
    const closing = !door.bugs.length && door.clock > 1.1 || door.module?.hp <= 0;
    door.open += ((closing ? 0 : 1) - door.open) * (1 - Math.exp(-7 * dt));
    if (closing && !door.bugs.length && door.open < .02) boss.door = null;
  }

  /**
   * Breaks a module out of the slab. It flies off as a small monolith, and a bug crawls out of the hole.
   * @param {!Object} module
   */
  function breakModule(module) {
    const x = boss.x + module.x * boss.r, y = boss.y + module.y * boss.r, angle = Math.atan2(module.y, module.x) + jitter(1);
    explode(x, y, PANIC, .4);
    sound.play("boom", { x: x / W, size: .5 });
    sound.play("glitch", { x: x / W });
    glitch = .6;
    award(150);
    report(`${module.name}.service: main process exited, code=killed`);
    addRock(SERVICE, { x, y, vx: Math.cos(angle) * 420 * unit, vy: Math.sin(angle) * 420 * unit, r: 18 * unit, goal: 22 * unit });
    hatch(x, y, false);
    if (!boss.exposed && boss.blocks.filter((block) => block.hp > 0).length <= MODULES.length / 2) {
      boss.exposed = true;
      announce("Eye exposed");
      report("hal: stop, Dave. I'm afraid.");
    }
    if (tiles.length && ++broken % 3 === 0) release(nextTitle(), x, y);
  }

  /** @param {number} power */
  function damageEye(power) {
    // Triple pulses help against crowds. The eye takes one hit at a time.
    if (!boss.exposed || boss.hurt > 0) return;
    boss.hurt = .1;
    boss.hp -= power;
    boss.heat = 1;
    award(10);
    sound.play("eye", { x: boss.x / W });
    if (boss.hp > 0) return;
    sound.music(null);
    sound.play("boom", { size: 1 });
    const { x, y } = boss;
    for (const module of boss.blocks.filter((block) => block.hp > 0)) {
      burst(x + module.x * boss.r, y + module.y * boss.r, PANIC, 16, 700);
    }
    explode(x, y + EYE_Y * boss.r, RED, 1);
    colors.forEach((color, i) => {
      ripple(x, y, color, 2 - i * .15);
      burst(x, y, color, 40, 900);
    });
    boss = null;
    bossBar.hidden = true;
    rocks.length = hazards.length = pickups.length = 0;
    tint = colors[0];
    report("hal: Daisy, Daisy...");
    report("system recovered");
    award(2000);
    over = won = true;
    pause = 1.6;
  }

  /**
   * Finds the part of the boss at a point.
   * @param {number} x
   * @param {number} y
   * @param {number} reach Extra distance that still counts.
   * @return {?Object} A module, the boss itself for its eye, or null.
   */
  function bossPart(x, y, reach) {
    const inside = (/** number */ px, /** number */ py, /** number */ w, /** number */ h) =>
      Math.abs(x - boss.x - px * boss.r) < w / 2 * boss.r + reach && Math.abs(y - boss.y - py * boss.r) < h / 2 * boss.r + reach;
    return boss.blocks.find((block) => block.hp > 0 && inside(block.x, block.y, MODULE.width, MODULE.height)) ??
      (inside(0, EYE_Y, 1, .5) ? boss : null);
  }

  /**
   * Error messages are wide. Bugs inside the slab are out of reach.
   * @param {!Object} rock
   * @param {number} x
   * @param {number} y
   * @param {number} reach Extra distance that still counts.
   * @return {boolean} Whether the rock reaches the point.
   */
  function touches(rock, x, y, reach) {
    if (rock.inside) return false;
    const side = rock.look.message ? rock.r * (rock.look.wide - 1) : 0;
    return Math.hypot(Math.max(0, Math.abs(rock.x - x) - side), rock.y - y) < rock.r * .85 + reach;
  }

  /** @return {{x: number, y: number}} The portrait's cybernetic eye. */
  const shipEye = () => ({ x: ship.x + ship.r * EYE.x, y: ship.y - ship.r * EYE.y });

  const guarded = () => ship.shield > 0 || powers.shield > 0;

  /** Throws an error message at the ship after a short warning. */
  function throwError() {
    const look = pick(ERRORS);
    sound.play("error", { x: boss.x / W });
    report(`error: ${look.message.toLowerCase()}`);
    addRock(look, { x: boss.x + jitter(1.8) * boss.r, y: boss.y + EYE_Y * boss.r, vx: 0, vy: 0, r: 6 * unit, goal: 27 * unit,
      hp: 3, fuse: .8, cruise: 0 });
  }

  /**
   * Marks a line of floor through the ship that is about to slam up.
   * @param {string} axis "x" for a column, "y" for a row.
   */
  function markLine(axis) {
    const at = ship ? ship[axis] : (axis === "x" ? W : H) / 2;
    sound.play("alarm");
    hazards.push({ axis, at, half: 48 * unit, clock: 1.7, rise: 0, warning: true });
  }

  /** @param {number} dt */
  function stepHazards(dt) {
    for (const line of hazards) {
      line.clock -= dt;
      if (line.warning && line.clock < .55) {
        line.warning = false;
        sound.play("slam");
        glitch = Math.max(glitch, .5);
      }
      const goal = line.warning || line.clock < .15 ? 0 : 1;
      line.rise += (goal - line.rise) * (1 - Math.exp(-22 * dt));
      if (ship && !guarded() && line.rise > .6 && Math.abs(ship[line.axis] - line.at) < line.half + ship.r * .4) loseShip();
    }
    hazards = hazards.filter((line) => line.clock > 0);
  }

  /** @param {number} dt */
  function stepBoss(dt) {
    boss.clock -= dt;
    boss.heat = Math.max(0, boss.heat - dt * 5);
    for (const block of boss.blocks) block.heat = Math.max(0, block.heat - dt * 4);
    const ease = 1 - Math.exp(-1.3 * dt), left = boss.blocks.filter((block) => block.hp > 0).length;
    const { x, y } = boss;
    boss.x += (W / 2 + Math.sin(time * .4) * W * .24 - boss.x) * ease;
    boss.y += (Math.max(H * .31, boss.r * 1.15 + 70) + Math.sin(time * .7) * H * .04 - boss.y) * ease;
    // The slab can outrun a bug, so it carries the ones that are still on their way out.
    for (const rock of rocks) {
      if (rock.side || rock.inside) { rock.x += boss.x - x; rock.y += boss.y - y; }
    }
    if (boss.door) stepBackdoor(dt);
    if (boss.clock > 0 || !ship) return;
    // Attacks take turns and speed up as the slab comes apart.
    const desperate = left < MODULES.length / 2;
    const attack = boss.turn++ % 3;
    if (attack === 0) {
      openBackdoor(desperate ? [true, false] : [true]);
    } else if (attack === 1) {
      for (let i = 0; i < (desperate ? 2 : 1); i++) throwError();
    } else {
      markLine("x");
      if (desperate) markLine("y");
    }
    boss.clock = 1.3 + 1.3 * left / MODULES.length;
  }

  /**
   * Aims at the mouse, or at the nearest enemy if the player has no mouse in hand.
   * @param {number} dt
   */
  function aim(dt) {
    const eye = shipEye();
    pointer.rest += dt;
    if (pointer.down || pointer.rest < MOUSE_REST) {
      const { x, y } = view.locate(pointer.x, pointer.y);
      ship.a = Math.atan2(y - eye.y, x - eye.x);
      ship.target = null;
      return;
    }
    const spots = rocks.filter((rock) => !rock.inside).map((rock) => ({ thing: rock, x: rock.x, y: rock.y }));
    if (boss?.exposed) spots.push({ thing: boss, x: boss.x, y: boss.y + EYE_Y * boss.r });
    else if (boss) {
      for (const block of boss.blocks) {
        if (block.hp > 0) spots.push({ thing: block, x: boss.x + block.x * boss.r, y: boss.y + block.y * boss.r });
      }
    }
    let spot = null, nearest = Infinity;
    for (const option of spots) {
      if (option.x < 0 || option.x > W || option.y < 0 || option.y > H) continue;
      // It stays on one enemy until another is clearly nearer.
      const distance = Math.hypot(option.x - eye.x, option.y - eye.y) * (option.thing === ship.target ? .75 : 1);
      if (distance < nearest) { spot = option; nearest = distance; }
    }
    ship.target = spot?.thing ?? null;
    if (!spot) return;
    // Aim where a moving enemy will be when the pulse arrives.
    const flight = Math.hypot(spot.x - eye.x, spot.y - eye.y) / (PULSE_SPEED * unit) * (powers.stasis ? SLOW : 1);
    const { vx = 0, vy = 0 } = spot.thing;
    const turn = Math.atan2(spot.y + vy * flight - eye.y, spot.x + vx * flight - eye.x) - ship.a;
    ship.a += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-14 * dt));
  }

  /** @param {number} dt */
  function stepShip(dt) {
    aim(dt);
    if (pointer.touch) {
      // The ship moves exactly as far as the finger.
      const { pull } = pointer;
      ship.vx = pull.x * 16;
      ship.vy = pull.y * 16;
      pull.x -= ship.vx * dt;
      pull.y -= ship.vy * dt;
    } else {
      const x = held.has("right") - held.has("left"), y = held.has("down") - held.has("up");
      const speed = SHIP_SPEED * unit / (Math.hypot(x, y) || 1), ease = 1 - Math.exp(-7 * dt);
      ship.vx += (x * speed - ship.vx) * ease;
      ship.vy += (y * speed - ship.vy) * ease;
    }
    if (Math.hypot(ship.vx, ship.vy) > 150 * unit) {
      const back = Math.atan2(-ship.vy, -ship.vx) + jitter(.6);
      sparks.push({ x: ship.x + Math.cos(back) * ship.r, y: ship.y + Math.sin(back) * ship.r, z: -10,
        vx: ship.vx + Math.cos(back) * 260 * unit, vy: ship.vy + Math.sin(back) * 260 * unit, vz: 0,
        color: RED, size: 5 * unit, life: .35 });
    }
    move(ship, ship.r, dt);
    ship.r += (ship.goal - ship.r) * (1 - Math.exp(-3 * dt));
    ship.shield = Math.max(0, ship.shield - dt);
    ship.reload -= dt;
    ship.flash = Math.max(0, ship.flash - dt * 9);
    const firing = held.has("fire") || pointer.down || (pointer.touch && ship.target);
    if (over || ship.reload > 0 || !firing) return;
    ship.reload = RELOAD;
    ship.flash = 1;
    sound.play("laser", { x: ship.x / W, strong: powers.overclock > 0 });
    const { x, y } = shipEye();
    for (const spread of powers.multi ? [0, -.2, .2] : [0]) {
      const a = ship.a + spread;
      pulses.push({ x, y, a, vx: Math.cos(a) * PULSE_SPEED * unit, vy: Math.sin(a) * PULSE_SPEED * unit, power: powers.overclock ? 2 : 1 });
    }
  }

  /**
   * Flies the laser pulses until they hit something or leave the screen.
   * @param {number} dt
   */
  function stepPulses(dt) {
    pulses = pulses.filter((pulse) => {
      pulse.x += pulse.vx * dt;
      pulse.y += pulse.vy * dt;
      const { x, y, power } = pulse, reach = 12 * unit;
      const rock = rocks.find((thing) => touches(thing, x, y, reach));
      const part = !rock && boss ? bossPart(x, y, reach * .5) : null;
      if (!rock && !part) return x > -80 && x < W + 80 && y > -80 && y < H + 80;
      burst(x, y, RED, 6, 340);
      hits.push({ x, y, life: 1 });
      if (rock) {
        damage(rock, power);
      } else if (part === boss) {
        damageEye(power);
      } else {
        part.heat = 1;
        sound.play("hit", { x: x / W });
        part.hp -= power;
        if (part.hp <= 0) breakModule(part);
      }
      if (part) showBoss();
      return false;
    });
    for (const hit of hits) hit.life -= dt * 7;
    hits = hits.filter((hit) => hit.life > 0);
  }

  /**
   * Moves a thing and wraps it around the screen edges.
   * @param {!Object} thing
   * @param {number} r How far it must be past an edge to wrap.
   * @param {number} dt
   */
  function move(thing, r, dt) {
    const wrap = (/** number */ v, /** number */ size) => v < -r ? size + r : v > size + r ? -r : v;
    thing.x = wrap(thing.x + thing.vx * dt, W);
    thing.y = wrap(thing.y + thing.vy * dt, H);
  }

  /** @param {number} dt Seconds since the last frame. */
  function step(dt) {
    time += dt;
    for (const list of [sparks, pickups]) {
      for (const item of list) item.life -= dt;
    }
    sparks = sparks.filter((s) => s.life > 0);
    pickups = pickups.filter((p) => p.life > 0);
    for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; }
    for (const r of ripples) r.t += r.speed * dt;
    ripples = ripples.filter((r) => r.t < Math.max(W, H) * 1.3);
    for (const power of Object.keys(powers)) {
      if ((powers[power] -= dt) <= 0) delete powers[power];
    }
    showPowers();

    // Slow time holds back everything but the player.
    const pace = powers.stasis ? dt * SLOW : dt;
    stepDives(pace);
    for (const rock of rocks) {
      if (rock.waiting) {
        holdFormation(rock, pace);
        continue;
      }
      if (rock.hunt > 0 && (rock.hunt -= pace) <= 0) rock.cruise = 170 * unit;
      if (rock.fuse > 0) {
        rock.heat = 1;
        if ((rock.fuse -= pace) <= 0) {
          const angle = Math.atan2((ship?.y ?? H) - rock.y, (ship?.x ?? W / 2) - rock.x), speed = 560 * unit;
          Object.assign(rock, { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, cruise: 260 * unit });
        }
      }
      const bug = rock.look === BUG;
      if (bug) crawl(rock, pace);
      // Diving letters and bugs bend toward the ship, but not enough to follow a sharp turn.
      const agility = rock.hunt > 0 ? 1.5 : rock.chase;
      if (agility && ship) {
        const heading = Math.atan2(rock.vy, rock.vx), v = Math.hypot(rock.vx, rock.vy);
        const turn = Math.atan2(ship.y - rock.y, ship.x - rock.x) - heading;
        const bend = heading + Math.max(-agility, Math.min(agility, Math.atan2(Math.sin(turn), Math.cos(turn)) * 4)) * pace;
        rock.vx = Math.cos(bend) * v;
        rock.vy = Math.sin(bend) * v;
      }
      const speed = Math.hypot(rock.vx, rock.vy) || 1;
      const cruise = rock.side ? 110 * unit : bug ? rock.cruise * (rock.dashing ? 1.9 : .12) : rock.cruise;
      const scale = (cruise + (speed - cruise) * Math.exp((bug ? -7 : -2.4) * pace)) / speed;
      rock.vx *= scale;
      rock.vy *= scale;
      rock.a = bug ? Math.atan2(rock.vy, rock.vx) : rock.a + rock.va * pace;
      rock.heat = Math.max(0, rock.heat - dt * 3);
      rock.r += (rock.goal * (1 - rock.far / 2) - rock.r) * (1 - Math.exp(-3 * dt));
      move(rock, rock.r * (rock.look.wide ?? 1), pace);
    }
    if (ship) stepShip(dt);
    if (boss) {
      // Slow time doesn't slow the laser, so the eye must be ready for the next pulse as usual.
      boss.hurt -= dt;
      stepBoss(pace);
    }
    stepHazards(pace);
    glitch = Math.max(boss ? .14 : 0, glitch - dt * 1.4);
    stepPulses(dt);

    const near = (/** !Object */ thing, /** number */ reach) =>
      Math.hypot(thing.x - ship.x, thing.y - ship.y) < reach;
    for (const pickup of pickups) {
      move(pickup, pickup.r, dt);
      if (!ship || !near(pickup, 240 * unit)) continue;
      // Titles drift toward a nearby ship.
      pickup.x += (ship.x - pickup.x) * 2.2 * dt;
      pickup.y += (ship.y - pickup.y) * 2.2 * dt;
    }
    if (ship) {
      const touched = pickups.filter((p) => near(p, 75 * unit));
      pickups = pickups.filter((p) => !touched.includes(p));
      touched.forEach(collect);
    }
    if (ship && !guarded() && rocks.some((r) => r.far < .5 && touches(r, ship.x, ship.y, ship.r * .6))) loseShip();

    if (pause > 0) {
      pause -= dt;
      if (pause > 0) return;
      if (over) end();
      else if (!ship) {
        launchShip();
        sound.play("launch");
      }
    }
    if (!over && !boss && !rocks.length) startWave();
  }

  /** @param {number} now */
  function frame(now) {
    const elapsed = Math.max(0, now - last) / 1000;
    last = now;
    try {
      // Slow frames take several small steps. A suspended tab must not teleport anything.
      for (let left = Math.min(.1, elapsed); left > 0; left -= 1 / 60) step(Math.min(1 / 60, left));
      const state = { ship, boss, rocks, pickups, sparks, ripples, pulses, hits, powers, blast, tint, unit, time, hazards, glitch };
      blast = null;
      view.render(state, elapsed);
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
    dialog.querySelector(".exit").addEventListener("click", () => dialog.close(), options);
    muteButton.addEventListener("click", (event) => {
      toggleMute();
      // After a click, Space must shoot again rather than press the button.
      if (event.detail) dialog.focus();
    }, options);
    showMute();
    for (const type of ["keydown", "pointerdown", "pointerup", "touchend"]) addEventListener(type, sound.unlock, options);
    // The landing page advances one project per wheel gesture unless it is handled here.
    dialog.addEventListener("wheel", (event) => event.preventDefault(), { ...options, passive: false });

    addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!event.repeat) typed = [...typed, event.code].slice(-CHEAT.length);
      if (typed.join() === CHEAT.join()) {
        typed = [];
        skipToBoss();
      }
      if (event.code === "KeyM" && !event.repeat) toggleMute();
      const action = KEYS[event.code];
      // Space presses a focused button, but holding it to shoot must not.
      if (action === "fire" && event.target.closest?.("button") && !event.repeat) return;
      if (!action && !SCROLL_KEYS.includes(event.code)) return;
      event.preventDefault();
      if (!action) return;
      held.add(action);
      pointer.touch = false;
    }, options);
    addEventListener("keyup", (event) => held.delete(KEYS[event.code]), options);
    addEventListener("blur", () => { held.clear(); pointer.down = false; }, options);

    const point = (/** !PointerEvent */ event) => {
      if (!event.isPrimary) return;
      const { clientX: x, clientY: y } = event;
      pointer.touch = event.pointerType !== "mouse";
      if (pointer.dragging) {
        pointer.pull.x += x - pointer.x;
        pointer.pull.y += y - pointer.y;
      }
      Object.assign(pointer, { x, y, rest: pointer.touch ? Infinity : 0 });
    };
    addEventListener("pointermove", point, options);
    addEventListener("pointerdown", (event) => {
      point(event);
      if (!event.isPrimary) return;
      if (pointer.touch) pointer.dragging = true;
      else if (!event.target.closest?.("button")) pointer.down = true;
    }, options);
    for (const type of ["pointerup", "pointercancel"]) {
      addEventListener(type, (event) => { if (event.isPrimary) pointer.down = pointer.dragging = false; }, options);
    }
    addEventListener("resize", resize, options);

    try {
      document.body.append(dialog);
      document.documentElement.classList.add("playing");
      dialog.showModal();
      resize();
      view.center();
      start();
    } catch {
      // The page would stay hidden behind a game that never opened.
      finish();
      return;
    }
    // The portrait leaves its place on the page to become the ship.
    ship.x = Math.min(W, Math.max(0, seat.left + seat.width / 2));
    ship.y = Math.min(H, Math.max(0, seat.top + seat.height / 2));
    ship.r = seat.height / 2;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });
}
