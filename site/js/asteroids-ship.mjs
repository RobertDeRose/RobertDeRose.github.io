// The player's ship in the easter egg: how it flies, aims and shoots.
import { weakSpots } from "./asteroids-boss.mjs";
import { EYE, RED, jitter, move, playAt } from "./asteroids-world.mjs";

/** @import {Game, Ship} from "./asteroids-world.mjs" */

const SIZE = 46;
// Seconds between laser pulses, that a new ship is safe, and that the mouse must rest before the ship aims by itself.
const RELOAD = .14, START_SHIELD = 6, MOUSE_REST = 3;
// Pixels per second at normal size, and how fast enemies move in slow time.
const SPEED = 480, PULSE_SPEED = 1150;
export const SLOW = .35;

/** @param {!Game} game */
export function launchShip(game) {
  const { W, H, unit, controls } = game;
  game.ship = { x: W / 2, y: H * .75, vx: 0, vy: 0, a: -Math.PI / 2, r: 4, goal: SIZE * unit, shield: START_SHIELD,
    reload: 0, flash: 0, target: null };
  controls.pull = { x: 0, y: 0 };
}

/**
 * @param {!Ship} ship
 * @return {{x: number, y: number}} Where the laser starts.
 */
const shipEye = (ship) => ({ x: ship.x + ship.r * EYE.x, y: ship.y - ship.r * EYE.y });

/**
 * @param {!Game} game
 * @return {?{thing: !Object, x: number, y: number}} The nearest enemy on the screen. The ship stays on one enemy until another
 *     is clearly nearer.
 */
function nearestEnemy({ ship, boss, rocks, W, H }) {
  const eye = shipEye(ship);
  const spots = rocks.filter((rock) => !rock.inside).map((rock) => ({ thing: rock, x: rock.x, y: rock.y }));
  if (boss) spots.push(...weakSpots(boss));
  let spot = null, nearest = Infinity;
  for (const option of spots) {
    if (option.x < 0 || option.x > W || option.y < 0 || option.y > H) continue;
    const distance = Math.hypot(option.x - eye.x, option.y - eye.y) * (option.thing === ship.target ? .75 : 1);
    if (distance < nearest) { spot = option; nearest = distance; }
  }
  return spot;
}

/**
 * Aims at the mouse, or at the nearest enemy if the player has no mouse in hand.
 * @param {!Game} game
 * @param {number} dt
 */
function aim(game, dt) {
  const { ship, controls, powers, unit } = game, eye = shipEye(ship);
  controls.rest += dt;
  if (controls.down || controls.rest < MOUSE_REST) {
    ship.a = Math.atan2(controls.target.y - eye.y, controls.target.x - eye.x);
    ship.target = null;
    return;
  }
  const spot = nearestEnemy(game);
  ship.target = spot?.thing ?? null;
  if (!spot) return;
  // Aim where a moving enemy will be when the pulse arrives.
  const flight = Math.hypot(spot.x - eye.x, spot.y - eye.y) / (PULSE_SPEED * unit) * (powers.stasis ? SLOW : 1);
  const { vx = 0, vy = 0 } = spot.thing;
  const turn = Math.atan2(spot.y + vy * flight - eye.y, spot.x + vx * flight - eye.x) - ship.a;
  ship.a += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-14 * dt));
}

/**
 * Turns the controls into speed.
 * @param {!Game} game
 * @param {number} dt
 */
function steer({ ship, controls, unit }, dt) {
  const { held, pull } = controls;
  if (controls.touch) {
    // The ship moves exactly as far as the finger.
    ship.vx = pull.x * 16;
    ship.vy = pull.y * 16;
    pull.x -= ship.vx * dt;
    pull.y -= ship.vy * dt;
    return;
  }
  const x = held.has("right") - held.has("left"), y = held.has("down") - held.has("up");
  const speed = SPEED * unit / (Math.hypot(x, y) || 1), ease = 1 - Math.exp(-7 * dt);
  ship.vx += (x * speed - ship.vx) * ease;
  ship.vy += (y * speed - ship.vy) * ease;
}

/**
 * Leaves a spark behind a fast ship.
 * @param {!Game} game
 */
function burnFuel({ ship, sparks, unit }) {
  if (Math.hypot(ship.vx, ship.vy) <= 150 * unit) return;
  const back = Math.atan2(-ship.vy, -ship.vx) + jitter(.6);
  sparks.push({ x: ship.x + Math.cos(back) * ship.r, y: ship.y + Math.sin(back) * ship.r, z: -10,
    vx: ship.vx + Math.cos(back) * 260 * unit, vy: ship.vy + Math.sin(back) * 260 * unit, vz: 0,
    color: RED, size: 5 * unit, life: .35 });
}

/**
 * Fires if the player wants to and the laser is ready. On a touchscreen it fires whenever it has a target.
 * @param {!Game} game
 */
function shoot(game) {
  const { ship, controls, powers, pulses, unit } = game;
  const firing = controls.held.has("fire") || controls.down || (controls.touch && ship.target);
  if (game.over || ship.reload > 0 || !firing) return;
  ship.reload = RELOAD;
  ship.flash = 1;
  playAt(game, "laser", ship.x, { strong: Boolean(powers.overclock) });
  const { x, y } = shipEye(ship);
  for (const spread of powers.multi ? [0, -.2, .2] : [0]) {
    const a = ship.a + spread;
    pulses.push({ x, y, a, vx: Math.cos(a) * PULSE_SPEED * unit, vy: Math.sin(a) * PULSE_SPEED * unit, power: powers.overclock ? 2 : 1 });
  }
}

/**
 * @param {!Game} game Its ship must exist.
 * @param {number} dt
 */
export function stepShip(game, dt) {
  const { ship } = game;
  aim(game, dt);
  steer(game, dt);
  burnFuel(game);
  move(game, ship, ship.r, dt);
  ship.r += (ship.goal - ship.r) * (1 - Math.exp(-3 * dt));
  ship.shield = Math.max(0, ship.shield - dt);
  ship.reload -= dt;
  ship.flash = Math.max(0, ship.flash - dt * 9);
  shoot(game);
}
