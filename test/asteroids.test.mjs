import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { MODULES, health } from "../site/js/asteroids-boss.mjs";
import { createControls, listen } from "../site/js/asteroids-controls.mjs";
import { skipToBoss, start, step } from "../site/js/asteroids-rules.mjs";
import { POWERUPS, createGame, resize } from "../site/js/asteroids-world.mjs";

/** @import {Game, Look, Rock} from "../site/js/asteroids-world.mjs" */

const LETTERS = [..."ABCDEF"].map((text, i) => ({ text, x: 300 + i * 200, y: 200, r: 40, color: "#fff", size: 1, word: 0 }));
const TILES = Object.entries(POWERUPS).map(([power, powerup]) => ({ name: power, color: "#abc", power, powerup }));

beforeEach(() => {
  // Every test plays the same game each time.
  let seed = 1;
  mock.method(Math, "random", () => (seed = seed * 16807 % 2147483647) / 2147483647);
});

/**
 * Starts a game without a page.
 * @param {!Array<!Look>=} tiles
 * @return {{game: !Game, cues: !Array<!Array>}} The game and what it has told the page.
 */
function begin(tiles = TILES) {
  const cues = [], cue = (/** string */ name) => (/** !Array */ ...values) => { cues.push([name, ...values]); };
  const game = createGame(LETTERS, tiles, ["#f00", "#0f0"], createControls(),
    Object.fromEntries(["play", "music", "report", "announce", "end"].map((name) => [name, cue(name)])));
  resize(game, 1600, 800);
  start(game);
  return { game, cues };
}

/**
 * @param {!Game} game
 * @param {number} seconds
 */
function run(game, seconds) {
  for (let i = Math.round(seconds * 60); i > 0; i--) step(game, 1 / 60);
}

/**
 * Runs the game until something happens, and fails if it does not happen within half a minute.
 * @param {!Game} game
 * @param {function(): boolean} happens
 */
function runUntil(game, happens) {
  for (let i = 0; i < 1800 && !happens(); i++) step(game, 1 / 60);
  assert.ok(happens(), `never: ${happens}`);
}

/**
 * Hits a point with one laser pulse.
 * @param {!Game} game
 * @param {number} x
 * @param {number} y
 * @param {number=} power
 */
function zap(game, x, y, power = 1) {
  game.pulses = [{ x, y, a: 0, vx: 0, vy: 0, power }];
  step(game, 1 / 60);
}

/**
 * Leaves one enemy that stands still, so that nothing else happens.
 * @param {!Game} game
 * @param {number} x
 * @param {number} y
 * @return {!Rock}
 */
function leaveOne(game, x, y) {
  const [rock] = game.rocks;
  game.rocks = [Object.assign(rock, { x, y, vx: 0, vy: 0, va: 0, cruise: 0, r: 40, goal: 40, hp: 1000 })];
  return rock;
}

/**
 * Drops a title onto the ship.
 * @param {!Game} game
 * @param {string} power
 */
function give(game, power) {
  const { x, y } = game.ship, look = TILES.find((tile) => tile.power === power);
  game.pickups.push({ look, powerup: true, x, y, vx: 0, vy: 0, r: 60, life: 10 });
  step(game, 1 / 60);
}

/**
 * Opens a fight against the boss with the ship safe and out of the way.
 * @param {!Array<!Look>=} tiles
 * @return {{game: !Game, cues: !Array<!Array>}}
 */
function meetBoss(tiles) {
  const fight = begin(tiles), { game } = fight;
  skipToBoss(game);
  Object.assign(game.ship, { x: 100, y: 700, shield: Infinity });
  return fight;
}

test("letters, then projects and letters, then the boss", () => {
  const { game, cues } = begin();
  assert.deepEqual(game.rocks.map((rock) => rock.look), LETTERS);
  assert.ok(game.rocks.every((rock, i) => rock.x === LETTERS[i].x && rock.y === LETTERS[i].y));
  game.lives = 1;
  game.rocks = [];
  step(game, 1 / 60);
  assert.deepEqual([game.wave, game.lives], [2, 2]);
  assert.deepEqual(new Set(game.rocks.map((rock) => rock.look)), new Set([...LETTERS, ...TILES]));
  game.rocks = [];
  step(game, 1 / 60);
  assert.deepEqual([game.wave, game.lives, game.boss.blocks.length], [3, 3, MODULES.length]);
  assert.deepEqual(cues.filter(([name]) => name === "music").map(([, song]) => song), ["letters", "dive", "boss"]);
});

test("letters wait in formation, glow, then dive at the ship", () => {
  const { game, cues } = begin();
  game.rocks = [];
  step(game, 1 / 60);
  game.ship.shield = Infinity;
  const letters = game.rocks.filter((rock) => rock.look.text);
  run(game, 2.5);
  assert.ok(letters.every((rock) => rock.waiting && !rock.warning && Math.abs(rock.y - 160) < 40));
  run(game, .3);
  const [diver, ...others] = letters.filter((rock) => rock.warning);
  assert.equal(others.length, 0);
  assert.equal(diver.heat, 1);
  run(game, .7);
  assert.equal(diver.waiting, false);
  assert.ok(diver.vy > 0);
  assert.ok(cues.some(([, name]) => name === "dive"));
});

test("without projects the boss comes second and no titles drop", () => {
  const { game } = begin([]);
  game.ship.shield = Infinity;
  for (const { x, y } of [...game.rocks]) zap(game, x, y, 2);
  assert.equal(game.broken, 0);
  game.rocks = [];
  step(game, 1 / 60);
  assert.equal(game.wave, 3);
  assert.ok(game.boss);
  for (const block of game.boss.blocks) zap(game, game.boss.x + block.x * game.boss.r, game.boss.y + block.y * game.boss.r, 6);
  assert.equal(game.pickups.length, 0);
});

test("every third broken letter releases a title until each project had a turn", () => {
  const { game } = begin();
  Object.assign(game.ship, { x: 100, y: 780, shield: Infinity });
  const titles = [];
  for (let broken = 1; broken <= 3 * TILES.length; broken++) {
    const rock = leaveOne(game, 800, 200);
    Object.assign(rock, { hp: 1, big: true });
    zap(game, 800, 200);
    assert.equal(game.pickups.length, broken % 3 ? 0 : 1);
    if (game.pickups.length) titles.push(game.pickups.pop().look);
    assert.equal(game.rocks.length, 2);
    // Only a big letter counts, and its pieces do not split again.
    zap(game, 800, 200);
    assert.equal(game.rocks.length, 1);
  }
  assert.deepEqual(new Set(titles), new Set(TILES));
});

test("a broken project always releases its own title", () => {
  const { game } = begin();
  game.rocks = [];
  step(game, 1 / 60);
  game.ship.shield = Infinity;
  const tile = game.rocks.find((rock) => rock.look.powerup);
  game.rocks = [Object.assign(tile, { x: 800, y: 200, vx: 0, vy: 0 })];
  zap(game, 800, 200, 4);
  assert.deepEqual(game.pickups.map((pickup) => pickup.look), [tile.look]);
  assert.equal(game.rocks.length, 3);
});

test("power-ups change the laser, start over when collected again and wear off", () => {
  const { game } = begin();
  leaveOne(game, 800, 100);
  Object.assign(game.ship, { x: 800, y: 700, shield: Infinity });
  give(game, "multi");
  give(game, "overclock");
  game.controls.held.add("fire");
  step(game, 1 / 60);
  assert.deepEqual(game.pulses.map((pulse) => pulse.power), [2, 2, 2]);
  assert.equal(new Set(game.pulses.map((pulse) => pulse.a)).size, 3);
  run(game, 6);
  give(game, "multi");
  assert.equal(game.powers.multi.left, POWERUPS.multi.time);
  run(game, 7);
  assert.deepEqual(Object.keys(game.powers), ["multi"]);
  run(game, 6);
  assert.deepEqual(game.powers, {});
});

test("a life helps up to five, but the cheat code may exceed that", () => {
  const { game } = begin();
  leaveOne(game, 800, 100);
  game.ship.shield = Infinity;
  for (const lives of [4, 5, 5]) {
    give(game, "life");
    assert.equal(game.lives, lives);
  }
  skipToBoss(game);
  assert.equal(game.lives, 8);
  Object.assign(game.ship, { x: 100, y: 700 });
  give(game, "life");
  assert.equal(game.lives, 8);
});

test("slow time holds back enemies but not the player", () => {
  const travel = (/** boolean */ slow) => {
    const { game } = begin(), rock = leaveOne(game, 800, 100), { ship } = game;
    if (slow) give(game, "stasis");
    Object.assign(rock, { x: 800, vx: 100, cruise: 100 });
    Object.assign(ship, { x: 400, y: 700, vx: 0, vy: 0, shield: Infinity });
    game.controls.held.add("right");
    run(game, 1);
    return { rock: rock.x - 800, ship: ship.x - 400 };
  };
  const usual = travel(false), slow = travel(true);
  assert.ok(Math.abs(slow.rock / usual.rock - .35) < .01, `${slow.rock} and ${usual.rock}`);
  assert.equal(slow.ship, usual.ship);
});

test("a crash costs a ship unless a shield is up, and the last one ends the game", () => {
  const { game, cues } = begin();
  const crash = () => { leaveOne(game, game.ship.x, game.ship.y); step(game, 1 / 60); };
  crash();
  assert.ok(game.ship);
  game.ship.shield = 0;
  give(game, "shield");
  crash();
  assert.ok(game.ship);
  game.powers = {};
  for (const lives of [2, 1]) {
    crash();
    assert.deepEqual([game.ship, game.lives], [null, lives]);
    run(game, 1.5);
    assert.ok(game.ship.shield > 5);
    game.ship.shield = 0;
  }
  crash();
  assert.deepEqual([game.over, game.ended], [true, false]);
  run(game, 1.5);
  assert.deepEqual([game.ended, game.won, game.ship], [true, false, null]);
  assert.equal(cues.filter(([name]) => name === "end").length, 1);
  // Clearing the screen afterwards starts nothing.
  game.rocks = [];
  run(game, 2);
  assert.equal(game.wave, 1);
  assert.equal(cues.filter(([name]) => name === "end").length, 1);
});

test("the cheat code works once per round and only while it runs", () => {
  const { game } = begin();
  skipToBoss(game);
  const { boss } = game;
  skipToBoss(game);
  assert.deepEqual([game.lives, game.wave], [6, 3]);
  assert.equal(game.boss, boss);
  start(game);
  game.over = true;
  skipToBoss(game);
  assert.deepEqual([game.lives, game.boss], [3, null]);
});

test("the eye is safe until half of the modules are gone, and takes one hit at a time", () => {
  const { game, cues } = meetBoss([]);
  const { boss } = game, eye = () => zap(game, boss.x, boss.y - boss.r * .875);
  run(game, 2);
  const full = boss.hp;
  eye();
  assert.equal(boss.hp, full);
  assert.equal(health(boss), 1);
  for (const [i, block] of boss.blocks.slice(0, MODULES.length / 2).entries()) {
    assert.equal(boss.exposed, false, `after ${i} modules`);
    game.rocks = [];
    zap(game, boss.x + block.x * boss.r, boss.y + block.y * boss.r, 6);
  }
  assert.ok(boss.exposed);
  assert.ok(cues.some(([, text]) => text === "Eye exposed"));
  game.rocks = [];
  boss.hurt = 0;
  eye();
  eye();
  assert.equal(boss.hp, full - 1);
  run(game, .2);
  game.rocks = [];
  eye();
  assert.equal(boss.hp, full - 2);
});

test("bugs walk out of a side of the boss and are out of reach until then", () => {
  const { game } = meetBoss();
  const { boss } = game;
  runUntil(game, () => game.rocks.length > 0);
  const [bug] = game.rocks, { side } = bug;
  assert.equal(side, boss.door.side);
  assert.ok(bug.inside);
  const { hp } = bug;
  zap(game, bug.x, bug.y);
  assert.equal(bug.hp, hp);
  runUntil(game, () => !bug.side);
  assert.ok((bug.x - boss.x) * side > boss.r / 2);
  runUntil(game, () => !bug.inside);
  zap(game, bug.x, bug.y);
  assert.equal(bug.hp, hp - 1);
});

test("the floor warns before it slams up below the ship", () => {
  for (const [away, shield, survives] of [[0, 0, false], [0, 5, true], [150, 0, true]]) {
    const { game, cues } = meetBoss([]);
    const { boss, ship } = game;
    // The third attack is the floor.
    Object.assign(boss, { turn: 2, clock: 0 });
    step(game, 1 / 60);
    assert.deepEqual(game.hazards.map((line) => [line.axis, line.at, line.warning]), [["x", ship.x, true]]);
    boss.clock = Infinity;
    ship.shield = 0;
    run(game, 1);
    assert.ok(game.ship);
    ship.x += away;
    ship.shield = shield;
    run(game, .6);
    assert.equal(Boolean(game.ship), survives, `${away} pixels away with ${shield} seconds of shield`);
    assert.ok(cues.some(([, name]) => name === "slam"));
  }
});

test("a shot that arrives after the result cannot turn a loss into a win", () => {
  const { game, cues } = meetBoss();
  const { boss } = game;
  Object.assign(boss, { exposed: true, hp: 1, y: 300, clock: Infinity });
  Object.assign(game, { lives: 1, hazards: [{ axis: "x", at: 100, half: 48, clock: .3, rise: 1, warning: false }] });
  game.ship.shield = 0;
  // It needs two seconds to the eye, and the result is final after 1.4 seconds.
  game.pulses = [{ x: boss.x - 600, y: boss.y - boss.r * .875, a: 0, vx: 300, vy: 0, power: 1 }];
  run(game, 1.5);
  assert.deepEqual([game.ended, game.won], [true, false]);
  const { score } = game;
  run(game, 5);
  assert.deepEqual([game.boss, boss.hp, game.won, game.score], [boss, 1, false, score]);
  assert.equal(cues.filter(([name]) => name === "end").length, 1);
});

test("a last shot still wins, and nothing changes the result after that", () => {
  const { game, cues } = meetBoss();
  const { boss } = game;
  Object.assign(boss, { exposed: true, hp: 1, y: 300, clock: Infinity });
  Object.assign(game, { lives: 1, hazards: [{ axis: "x", at: 100, half: 48, clock: .3, rise: 1, warning: false }] });
  game.ship.shield = 0;
  step(game, 1 / 60);
  assert.deepEqual([game.ship, game.over], [null, true]);
  game.pickups.push({ look: TILES[0], powerup: true, x: 900, y: 700, vx: 0, vy: 0, r: 60, life: Infinity });
  zap(game, boss.x, boss.y - boss.r * .875);
  assert.deepEqual([game.boss, game.won, game.ended], [null, true, false]);
  assert.deepEqual([game.rocks, game.pickups, game.hazards], [[], [], []]);
  run(game, 2);
  assert.ok(game.ended);
  assert.deepEqual(cues.slice(-2), [["music", "won"], ["end"]]);
  const { score, lives, wave } = game, { length } = cues;
  run(game, 5);
  assert.deepEqual([game.score, game.lives, game.wave, cues.length], [score, lives, wave, length]);

  start(game);
  assert.deepEqual([game.score, game.lives, game.wave, game.won, game.ended], [0, 3, 1, false, false]);
});

test("the ship aims at the mouse, and at the nearest enemy once the mouse rests", () => {
  const { game } = begin();
  const { ship, controls } = game;
  Object.assign(ship, { x: 800, y: 400, r: 46, shield: Infinity });
  leaveOne(game, 800, 100);
  Object.assign(controls, { rest: 0, target: { x: 1500, y: 400 } });
  run(game, 2.9);
  assert.ok(Math.abs(ship.a) < .02);
  run(game, 1);
  assert.ok(Math.abs(ship.a + Math.PI / 2) < .05);
  assert.equal(ship.target, game.rocks[0]);
  // Holding the button keeps the mouse in charge.
  controls.down = true;
  run(game, 1);
  assert.ok(Math.abs(ship.a) < .02);
  assert.equal(ship.target, null);
});

test("a finger moves the ship exactly as far, and the ship shoots by itself", () => {
  const { game } = begin();
  Object.assign(game.ship, { x: 800, y: 600, shield: Infinity });
  leaveOne(game, 800, 100);
  Object.assign(game.controls, { touch: true, pull: { x: 120, y: -80 } });
  run(game, 1);
  assert.ok(Math.hypot(game.ship.x - 920, game.ship.y - 520) < .01);
  assert.ok(game.pulses.length > 0);
});

test("things keep their relative place when the window changes, even through no size at all", () => {
  const { game } = begin(), rock = leaveOne(game, 400, 200);
  resize(game, 800, 1600);
  assert.deepEqual([rock.x, rock.y, game.ship.x, game.ship.y], [200, 400, 400, 1200]);
  resize(game, 0, 0);
  step(game, 1 / 60);
  resize(game, 1600, 800);
  assert.ok([rock.x, rock.y, game.ship.x, game.ship.y].every(Number.isFinite));
  assert.deepEqual([game.W, game.H], [1600, 800]);
});

/**
 * Connects controls to a target that stands in for the window.
 * @param {!Object=} parts Extra properties of the target.
 * @return {!Object} The controls, what was asked for, and a way to send events.
 */
function connect(parts = {}) {
  const controls = createControls(), asked = [], stop = new AbortController();
  const target = Object.assign(new EventTarget(), parts);
  listen(controls, target, { cheat: () => asked.push("cheat"), mute: () => asked.push("mute") }, stop.signal);
  const send = (/** string */ type, /** !Object */ values) => {
    const event = Object.assign(new Event(type, { cancelable: true }), values);
    target.dispatchEvent(event);
    return event;
  };
  return { controls, asked, send, stop };
}

test("keys fly the ship, and the page keeps the ones that the game does not use", () => {
  const { controls: { held }, asked, send, stop } = connect();
  assert.ok(send("keydown", { code: "KeyW" }).defaultPrevented);
  send("keydown", { code: "ArrowRight" });
  send("keydown", { code: "Space" });
  assert.deepEqual([...held], ["up", "right", "fire"]);
  send("keyup", { code: "KeyW" });
  assert.deepEqual([...held], ["right", "fire"]);
  send("blur");
  assert.equal(held.size, 0);
  assert.ok(send("keydown", { code: "PageDown" }).defaultPrevented);
  for (const values of [{ code: "Tab" }, { code: "KeyR" }, { code: "KeyA", metaKey: true }]) {
    assert.equal(send("keydown", values).defaultPrevented, false);
  }
  assert.equal(held.size, 0);
  send("keydown", { code: "KeyM" });
  send("keydown", { code: "KeyM", repeat: true });
  assert.deepEqual(asked, ["mute"]);
  stop.abort();
  send("keydown", { code: "Space" });
  assert.equal(held.size, 0);
});

test("letting go of one of two keys for the same direction keeps the other", () => {
  const { controls: { held }, send } = connect();
  for (const [letter, arrow] of [["KeyW", "ArrowUp"], ["KeyA", "ArrowLeft"], ["KeyS", "ArrowDown"], ["KeyD", "ArrowRight"]]) {
    send("keydown", { code: letter });
    send("keydown", { code: arrow });
    send("keyup", { code: arrow });
    assert.equal(held.size, 1, letter);
    send("keyup", { code: letter });
    assert.equal(held.size, 0, letter);
  }
});

test("the cheat code needs every key in order", () => {
  const { asked, send } = connect();
  const code = ["Up", "Up", "Down", "Down", "Left", "Right", "Left", "Right"].map((key) => `Arrow${key}`).concat("KeyB", "KeyA");
  const type = (/** !Array<string> */ codes) => { for (const key of codes) send("keydown", { code: key }); };
  type(code.toSpliced(4, 1));
  assert.deepEqual(asked, []);
  // Holding a key types it once.
  for (const key of code) send("keydown", { code: key, repeat: true });
  assert.deepEqual(asked, []);
  // A third press of Up before the code does no harm.
  type(["ArrowUp", ...code]);
  assert.deepEqual(asked, ["cheat"]);
  type(["KeyA"]);
  assert.deepEqual(asked, ["cheat"]);
});

test("a finger drags, a mouse aims and shoots, and buttons keep their clicks", () => {
  const finger = { isPrimary: true, pointerType: "touch" }, mouse = { isPrimary: true, pointerType: "mouse" };
  const { controls, send } = connect();
  send("pointerdown", { ...finger, clientX: 100, clientY: 100 });
  send("pointermove", { ...finger, clientX: 130, clientY: 90 });
  send("pointermove", { ...finger, isPrimary: false, clientX: 900, clientY: 900 });
  assert.deepEqual(controls.pull, { x: 30, y: -10 });
  assert.deepEqual([controls.touch, controls.down], [true, false]);
  send("pointerup", { ...finger, clientX: 130, clientY: 90 });
  send("pointermove", { ...finger, clientX: 400, clientY: 400 });
  assert.deepEqual(controls.pull, { x: 30, y: -10 });

  send("pointerdown", { ...mouse, clientX: 50, clientY: 60 });
  assert.deepEqual([controls.touch, controls.down, controls.rest, controls.x, controls.y], [false, true, 0, 50, 60]);
  send("pointercancel", mouse);
  assert.equal(controls.down, false);

  const button = connect({ closest: () => true });
  button.send("pointerdown", { ...mouse, clientX: 50, clientY: 60 });
  assert.equal(button.controls.down, false);
  assert.equal(button.send("keydown", { code: "Space" }).defaultPrevented, false);
  assert.ok(button.send("keydown", { code: "Space", repeat: true }).defaultPrevented);
});
