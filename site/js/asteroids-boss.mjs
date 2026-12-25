// The easter egg's final boss: the Monolith, the bugs and errors that it sheds, and the floor that it slams up.
import {
  PANIC, RED, TAU, addRock, award, breakOpen, burst, explode, guarded, jitter, loseShip, pick, playAt, ripple,
} from "./asteroids-world.mjs";

/** @import {Block, Boss, Game, Rock} from "./asteroids-world.mjs" */

const EYE_HP = 35, MODULE_HP = 6, MAX_ROCKS = 7;
// The Monolith is a slab in the proportions 1:4:9, one unit wide. HAL's eye sits in the top part.
// Ten memory modules, two across, make up the rest. Losing half of them exposes the eye.
export const MODULE = { width: .5, height: .35 }, EYE_Y = -.875;
export const MODULES = ["auth", "users", "mail", "billing", "legacy", "cron", "do-not-touch", "queue", "tmp_final", "db"]
  .map((name, i) => ({ name, x: (i % 2 - .5) * MODULE.width, y: -.45 + Math.floor(i / 2) * MODULE.height }));
export const BUG = { kind: "bug", color: "#b4ff1f" };
const SERVICE = { kind: "service", color: "#7f9dff", wide: 1 };
const ERRORS = ["SEGFAULT", "OUT OF MEMORY", "STACK OVERFLOW", "NULL POINTER", "DEADLOCK", "I'M SORRY, DAVE"]
  .map((message) => ({ kind: "error", color: PANIC, wide: 2.6, message }));

/**
 * @param {!Boss} boss
 * @return {!Array<!Block>} The modules that are still in place.
 */
const intact = (boss) => boss.blocks.filter((block) => block.hp > 0);

/**
 * @param {!Boss} boss
 * @return {number} From zero to one.
 */
export const health = (boss) =>
  boss.blocks.reduce((sum, block) => sum + Math.max(0, block.hp), boss.hp) / (EYE_HP + MODULES.length * MODULE_HP);

/** @param {!Game} game */
export function summonBoss(game) {
  const r = Math.max(120 * game.unit, 86);
  game.cues.announce("Kernel panic");
  game.tint = PANIC;
  game.glitch = 1;
  game.boss = { x: game.W / 2, y: -r * 1.3, r, hp: EYE_HP, blocks: MODULES.map((module) => ({ ...module, hp: MODULE_HP, heat: 0 })),
    exposed: false, clock: 3, turn: 0, heat: 0, hurt: 0, door: null };
  game.cues.report("Kernel panic - not syncing: legacy monolith");
  game.cues.report("hal: good evening. I am watching you.");
}

/**
 * Finds the part of the boss at a point.
 * @param {!Boss} boss
 * @param {number} x
 * @param {number} y
 * @param {number} reach Extra distance that still counts.
 * @return {(?Block|!Boss)} A module, the boss itself for its eye, or null.
 */
export function bossPart(boss, x, y, reach) {
  const inside = (/** number */ px, /** number */ py, /** number */ w, /** number */ h) =>
    Math.abs(x - boss.x - px * boss.r) < w / 2 * boss.r + reach && Math.abs(y - boss.y - py * boss.r) < h / 2 * boss.r + reach;
  return intact(boss).find((block) => inside(block.x, block.y, MODULE.width, MODULE.height)) ??
    (inside(0, EYE_Y, 1, .5) ? boss : null);
}

/**
 * @param {!Boss} boss
 * @return {!Array<{thing: (!Block|!Boss), x: number, y: number}>} What is worth shooting at: the modules, or an exposed eye.
 */
export const weakSpots = (boss) => boss.exposed
  ? [{ thing: boss, x: boss.x, y: boss.y + EYE_Y * boss.r }]
  : intact(boss).map((block) => ({ thing: block, x: boss.x + block.x * boss.r, y: boss.y + block.y * boss.r }));

/**
 * Adds a bug, unless there are enough. A big one splits when shot.
 * @param {!Game} game
 * @param {number} x
 * @param {number} y
 * @param {boolean} big
 * @param {number=} side Side of the Monolith that it walks out of, or zero to climb up where it is.
 */
function hatch(game, x, y, big, side = 0) {
  const { rocks, unit, cues } = game;
  if (rocks.length >= MAX_ROCKS) return;
  const goal = (big ? 30 : 20) * unit, angle = side ? Math.atan2(0, side) : Math.random() * TAU, speed = (side ? 110 : 30) * unit;
  addRock(game, BUG, { x, y, z: -45 * unit, far: 1, inside: true, side, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    r: goal * .5, goal, hp: big ? 4 : 1, big, dashing: Boolean(side), clock: .6, cruise: (big ? 100 : 135) * unit });
  playAt(game, "bug", x);
  cues.report(`BUG: unable to handle request at ${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}`);
}

/**
 * Makes a bug stop to aim, then lunge. It turns well while it aims, but hardly during the lunge.
 * @param {!Game} game
 * @param {!Rock} bug
 * @param {number} dt
 */
export function crawl({ boss, unit }, bug, dt) {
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
 * Opens a door in the side of the slab that has more room.
 * @param {!Game} game
 * @param {!Array<boolean>} bugs Whether each one is big.
 */
function openBackdoor(game, bugs) {
  const { boss, rocks, W, cues } = game;
  if (boss.door || rocks.length >= MAX_ROCKS) return;
  const side = boss.x < W / 2 ? 1 : -1;
  const module = pick(intact(boss).filter((block) => block.x * side > 0));
  boss.door = { side, module, y: module?.y ?? EYE_Y, open: 0, clock: 0, bugs };
  playAt(game, "door", boss.x);
  cues.report("backdoor: listening on port 31337");
}

/**
 * Lets the bugs out one after another, then closes the door.
 * @param {!Game} game
 * @param {number} dt
 */
function stepBackdoor(game, dt) {
  const { boss } = game, { door } = boss;
  door.clock += dt;
  if (door.bugs.length && door.clock > .5) {
    door.clock = 0;
    hatch(game, boss.x, boss.y + door.y * boss.r, door.bugs.shift(), door.side);
  }
  const closing = !door.bugs.length && door.clock > 1.1 || door.module?.hp <= 0;
  door.open += ((closing ? 0 : 1) - door.open) * (1 - Math.exp(-7 * dt));
  if (closing && !door.bugs.length && door.open < .02) boss.door = null;
}

/**
 * Throws an error message at the ship after a short warning.
 * @param {!Game} game
 */
function throwError(game) {
  const { boss, unit, cues } = game, look = pick(ERRORS);
  playAt(game, "error", boss.x);
  cues.report(`error: ${look.message.toLowerCase()}`);
  addRock(game, look, { x: boss.x + jitter(1.8) * boss.r, y: boss.y + EYE_Y * boss.r, vx: 0, vy: 0, r: 6 * unit, goal: 27 * unit,
    hp: 3, fuse: .8, cruise: 0 });
}

/**
 * Marks a line of floor through the ship that is about to slam up.
 * @param {!Game} game
 * @param {string} axis "x" for a column, "y" for a row.
 */
function markLine({ ship, hazards, W, H, unit, cues }, axis) {
  const at = ship ? ship[axis] : (axis === "x" ? W : H) / 2;
  cues.play("alarm");
  hazards.push({ axis, at, half: 48 * unit, clock: 1.7, rise: 0, warning: true });
}

/**
 * @param {!Game} game
 * @param {number} dt
 */
export function stepHazards(game, dt) {
  for (const line of game.hazards) {
    line.clock -= dt;
    if (line.warning && line.clock < .55) {
      line.warning = false;
      game.cues.play("slam");
      game.glitch = Math.max(game.glitch, .5);
    }
    const goal = line.warning || line.clock < .15 ? 0 : 1, { ship } = game;
    line.rise += (goal - line.rise) * (1 - Math.exp(-22 * dt));
    if (ship && !guarded(game) && line.rise > .6 && Math.abs(ship[line.axis] - line.at) < line.half + ship.r * .4) loseShip(game);
  }
  game.hazards = game.hazards.filter((line) => line.clock > 0);
}

/**
 * Attacks take turns and speed up as the slab comes apart.
 * @param {!Game} game
 */
function attack(game) {
  const { boss } = game, left = intact(boss).length, desperate = left < MODULES.length / 2;
  const turn = boss.turn++ % 3;
  if (turn === 0) {
    openBackdoor(game, desperate ? [true, false] : [true]);
  } else if (turn === 1) {
    for (let i = 0; i < (desperate ? 2 : 1); i++) throwError(game);
  } else {
    markLine(game, "x");
    if (desperate) markLine(game, "y");
  }
  boss.clock = 1.3 + 1.3 * left / MODULES.length;
}

/**
 * @param {!Game} game
 * @param {number} dt
 */
export function stepBoss(game, dt) {
  const { boss, W, H, time } = game, { x, y } = boss, ease = 1 - Math.exp(-1.3 * dt);
  boss.clock -= dt;
  boss.heat = Math.max(0, boss.heat - dt * 5);
  for (const block of boss.blocks) block.heat = Math.max(0, block.heat - dt * 4);
  boss.x += (W / 2 + Math.sin(time * .4) * W * .24 - boss.x) * ease;
  boss.y += (Math.max(H * .31, boss.r * 1.15 + 70) + Math.sin(time * .7) * H * .04 - boss.y) * ease;
  // The slab can outrun a bug, so it carries the ones that are still on their way out.
  for (const rock of game.rocks) {
    if (rock.side || rock.inside) { rock.x += boss.x - x; rock.y += boss.y - y; }
  }
  if (boss.door) stepBackdoor(game, dt);
  if (boss.clock <= 0 && game.ship) attack(game);
}

/**
 * Breaks a module out of the slab. It flies off as a small monolith, and a bug crawls out of the hole.
 * @param {!Game} game
 * @param {!Block} module
 */
function breakModule(game, module) {
  const { boss, unit, cues } = game;
  const x = boss.x + module.x * boss.r, y = boss.y + module.y * boss.r, angle = Math.atan2(module.y, module.x) + jitter(1);
  explode(game, x, y, PANIC, .4);
  playAt(game, "boom", x, { size: .5 });
  playAt(game, "glitch", x);
  game.glitch = .6;
  award(game, 150);
  cues.report(`${module.name}.service: main process exited, code=killed`);
  addRock(game, SERVICE, { x, y, vx: Math.cos(angle) * 420 * unit, vy: Math.sin(angle) * 420 * unit, r: 18 * unit, goal: 22 * unit });
  hatch(game, x, y, false);
  if (!boss.exposed && intact(boss).length <= MODULES.length / 2) {
    boss.exposed = true;
    cues.announce("Eye exposed");
    cues.report("hal: stop, Dave. I'm afraid.");
  }
  breakOpen(game, x, y);
}

/**
 * Wins the round.
 * @param {!Game} game
 */
function destroyBoss(game) {
  const { boss, colors, cues } = game, { x, y } = boss;
  cues.music(null);
  cues.play("boom", { size: 1 });
  for (const module of intact(boss)) burst(game, x + module.x * boss.r, y + module.y * boss.r, PANIC, 16, 700);
  explode(game, x, y + EYE_Y * boss.r, RED, 1);
  colors.forEach((color, i) => {
    ripple(game, x, y, color, 2 - i * .15);
    burst(game, x, y, color, 40, 900);
  });
  // Nothing may be left that could still change the result.
  Object.assign(game, { boss: null, rocks: [], hazards: [], pickups: [], tint: colors[0] });
  cues.report("hal: Daisy, Daisy...");
  cues.report("system recovered");
  award(game, 2000);
  Object.assign(game, { over: true, won: true, pause: 1.6 });
}

/**
 * @param {!Game} game
 * @param {(!Block|!Boss)} part What bossPart has found.
 * @param {number} power
 * @param {number} x Where the laser hits.
 */
export function damageBoss(game, part, power, x) {
  const { boss } = game;
  if (part !== boss) {
    part.heat = 1;
    playAt(game, "hit", x);
    part.hp -= power;
    if (part.hp <= 0) breakModule(game, part);
    return;
  }
  // Triple pulses help against crowds. The eye takes one hit at a time.
  if (!boss.exposed || boss.hurt > 0) return;
  boss.hurt = .1;
  boss.hp -= power;
  boss.heat = 1;
  award(game, 10);
  playAt(game, "eye", boss.x);
  if (boss.hp <= 0) destroyBoss(game);
}
