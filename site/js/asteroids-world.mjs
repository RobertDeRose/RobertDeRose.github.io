// The state of the easter egg's game, and what can happen anywhere in it. The rules never touch the page. They read what the
// player wants from the state, and the page draws the state and answers the cues.

/** @import {Controls} from "./asteroids-controls.mjs" */

export const TAU = Math.PI * 2;
export const RED = "#ff2438", PANIC = "#c026ff";
/** The portrait's cybernetic eye, relative to its center and radius. */
export const EYE = { x: .135, y: .16 };
/** A project picks one by name in projects.json. Those with a time wear off. */
export const POWERUPS = {
  life: { label: "+1 life" },
  stasis: { label: "Slow time", time: 9 },
  overclock: { label: "Double damage", time: 12 },
  multi: { label: "Triple laser", time: 12 },
  shield: { label: "Shield", time: 8 },
};
const LIVES = 3;

/**
 * What the rules tell the page about. "play" starts a sound effect, "music" changes the song or stops it, "report" adds a
 * line to the kernel log, "announce" shows a banner, and "end" means that the result is final.
 * @typedef {{play: function(string, !Object=), music: function(?string), report: function(string),
 *     announce: function(string), end: function()}} Cues
 */

/**
 * How a thing looks. A letter has a text and its place on the page. "size" scales it, "stretch" its width, and "word" counts
 * the words before it. A project has a picture and a power-up. Everything else has a kind, and an error also has a message.
 * "wide" is its width in radii.
 * @typedef {{color: string, kind: (string|undefined), wide: (number|undefined), message: (string|undefined),
 *     text: (string|undefined), x: (number|undefined), y: (number|undefined), r: (number|undefined),
 *     size: (number|undefined), stretch: (number|undefined), outline: (boolean|undefined), word: (number|undefined),
 *     picture: (!HTMLImageElement|undefined), name: (string|undefined), power: (string|undefined),
 *     powerup: ({label: string, time: (number|undefined)}|undefined)}} Look
 */

/**
 * The player's ship. "a" is where it aims. "shield", "reload" and "flash" count down, and "r" grows to "goal".
 * @typedef {{x: number, y: number, vx: number, vy: number, a: number, r: number, goal: number, shield: number,
 *     reload: number, flash: number, target: ?Object}} Ship
 */

/**
 * An enemy that flies. It slows to its cruising speed, its radius grows to "goal", and "heat" shows a hit. A big one splits.
 * A letter waits in formation until its warning ends, then hunts. An error flies off once its fuse burns down. A bug steps
 * out of a side of the Monolith, or climbs from far below, and is out of reach while it is inside. Then it takes turns
 * dashing.
 * @typedef {{look: !Look, x: number, y: number, z: number, vx: number, vy: number, a: number, va: number, r: number,
 *     goal: number, hp: number, heat: number, big: boolean, cruise: number, clock: number, far: number, inside: boolean,
 *     steps: number, waiting: (boolean|undefined), warning: (number|undefined), hunt: (number|undefined),
 *     fuse: (number|undefined), side: (number|undefined), dashing: (boolean|undefined), chase: (number|undefined)}} Rock
 */

/**
 * A module of the Monolith. Its place is relative to the middle, in widths of the slab.
 * @typedef {{name: string, x: number, y: number, hp: number, heat: number}} Block
 */

/**
 * An opening in a side of the Monolith. "bugs" holds whether each one that is still to come is big.
 * @typedef {{side: number, module: (!Block|undefined), y: number, open: number, clock: number, bugs: !Array<boolean>}} Door
 */

/**
 * The Monolith. "r" is its width and "hp" belongs to the eye, which is safe until it is exposed. "clock" runs until the next
 * attack.
 * @typedef {{x: number, y: number, r: number, hp: number, blocks: !Array<!Block>, exposed: boolean, clock: number,
 *     turn: number, heat: number, hurt: number, door: ?Door}} Boss
 */

/**
 * A line of floor that slams up. "axis" is "x" for a column and "y" for a row.
 * @typedef {{axis: string, at: number, half: number, clock: number, rise: number, warning: boolean}} Hazard
 */

/**
 * A project's title that drifts until the ship collects it or its life runs out.
 * @typedef {{look: !Look, powerup: boolean, x: number, y: number, vx: number, vy: number, r: number, life: number}} Pickup
 */

/**
 * The whole game. Lengths are in CSS pixels, times in seconds, and "unit" scales both sizes and speeds to the window.
 * "powers" holds the seconds left of each active power-up and the color of its title. "blast" is the latest explosion since
 * the last picture. "over" stops the waves and "ended" makes the result final. A shot in between can still win.
 * @typedef {{glyphs: !Array<!Look>, tiles: !Array<!Look>, colors: !Array<string>, controls: !Controls, cues: !Cues,
 *     W: number, H: number, unit: number, time: number, ship: ?Ship, boss: ?Boss, rocks: !Array<!Rock>,
 *     pickups: !Array<!Pickup>, sparks: !Array<!Object>, ripples: !Array<!Object>, pulses: !Array<!Object>,
 *     hits: !Array<!Object>, hazards: !Array<!Hazard>, powers: !Object<string, {left: number, color: string}>,
 *     blast: ?{x: number, y: number, color: string, size: number}, tint: string, glitch: number, deck: !Array<!Look>,
 *     broken: number, diveClock: number, score: number, lives: number, wave: number, pause: number, over: boolean,
 *     won: boolean, ended: boolean}} Game
 */

/**
 * @param {number} spread
 * @return {number} At most half of the spread away from zero.
 */
export const jitter = (spread) => (Math.random() - .5) * spread;
/**
 * @param {!Array<T>} list
 * @return {(T|undefined)} Undefined if the list is empty.
 * @template T
 */
export const pick = (list) => list[Math.floor(Math.random() * list.length)];

/**
 * @param {!Array<string>} colors Section colors.
 * @return {!Object} The part of the game that starts over with each round.
 */
export const freshRound = (colors) => ({
  ship: null, boss: null, rocks: [], pickups: [], sparks: [], ripples: [], pulses: [], hits: [], hazards: [], deck: [],
  powers: {}, blast: null, tint: colors[0], glitch: 0, broken: 0, diveClock: 0,
  score: 0, lives: LIVES, wave: 0, pause: 0, over: false, won: false, ended: false,
});

/**
 * @param {!Array<!Look>} glyphs Letters of the name.
 * @param {!Array<!Look>} tiles Projects.
 * @param {!Array<string>} colors Section colors.
 * @param {!Controls} controls
 * @param {!Cues} cues
 * @return {!Game} An empty game. It needs a size and a start.
 */
export const createGame = (glyphs, tiles, colors, controls, cues) =>
  ({ glyphs, tiles, colors, controls, cues, W: 1, H: 1, unit: 1, time: 0, ...freshRound(colors) });

/**
 * Fits the game to the window. The ship, enemies and titles keep their relative place.
 * @param {!Game} game
 * @param {number} width
 * @param {number} height
 */
export function resize(game, width, height) {
  // A window can shrink to nothing, but everything must find its place again when it grows.
  const W = Math.max(1, width), H = Math.max(1, height);
  for (const thing of [game.ship, game.boss, ...game.rocks, ...game.pickups]) {
    if (thing) { thing.x *= W / game.W; thing.y *= H / game.H; }
  }
  Object.assign(game, { W, H, unit: Math.max(.6, Math.min(1.15, Math.min(W, H) / 800)) });
}

/**
 * Gives back one lost life after a wave. Lives from power-ups and the cheat code stay.
 * @param {!Game} game
 */
export function refillLife(game) {
  if (game.lives < LIVES) game.lives++;
}

/**
 * Plays a sound where it happens.
 * @param {!Game} game
 * @param {string} name
 * @param {number} x
 * @param {!Object=} options
 */
export const playAt = (game, name, x, options) => game.cues.play(name, { x: x / game.W, ...options });

/**
 * @param {!Game} game
 * @param {number} points
 */
export function award(game, points) {
  game.score += points;
}

/**
 * Rocks start fast and slow to their cruising speed. Their radius eases to its goal.
 * @param {!Game} game
 * @param {!Look} look
 * @param {!Object} state Overrides for the initial position, speed and size.
 */
export function addRock({ rocks, unit }, look, state) {
  rocks.push({ look, a: 0, va: 1 + Math.random() * 1.2, hp: 1, heat: 0, big: false, z: 0, far: 0, inside: false, steps: 0,
    clock: 0, cruise: (60 + Math.random() * 65) * unit, ...state });
}

/**
 * Sends a wave across the floor.
 * @param {!Game} game
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} speed One is 420 pixels per second.
 */
export function ripple(game, x, y, color, speed) {
  game.ripples.push({ x, y, t: 0, color, speed: speed * 420 });
}

/**
 * Throws sparks outward from a point.
 * @param {!Game} game
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} count
 * @param {number} speed Of the fastest spark, in pixels per second at normal size.
 */
export function burst({ sparks, unit }, x, y, color, count, speed) {
  for (let i = 0; i < count && sparks.length < 500; i++) {
    const angle = Math.random() * TAU, v = Math.random() * speed * unit;
    sparks.push({ x, y, z: 0, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, vz: jitter(speed) * unit,
      color, size: (2 + Math.random() * 5) * unit, life: .4 + Math.random() * .7 });
  }
}

/**
 * @param {!Game} game
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} size Zero to one.
 */
export function explode(game, x, y, color, size) {
  burst(game, x, y, color, 14 + size * 50, 300 + size * 500);
  ripple(game, x, y, color, 1 + size);
  game.blast = { x, y, color, size };
}

/**
 * Releases a project's title.
 * @param {!Game} game
 * @param {!Look} look Project.
 * @param {number} x
 * @param {number} y
 */
export function release({ pickups, unit }, look, x, y) {
  pickups.push({ look, powerup: true, x, y, vx: jitter(80) * unit, vy: jitter(80) * unit, r: 62 * unit, life: 13 });
}

/**
 * Counts a broken letter or module. Every third one releases a title from a shuffled deck, so each title gets its turn.
 * @param {!Game} game
 * @param {number} x
 * @param {number} y
 */
export function breakOpen(game, x, y) {
  const { tiles } = game;
  if (!tiles.length || ++game.broken % 3) return;
  if (!game.deck.length) {
    game.deck = tiles.map((tile) => [Math.random(), tile]).sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
  }
  release(game, game.deck.pop(), x, y);
}

/**
 * Moves a thing and wraps it around the screen edges.
 * @param {!Game} game
 * @param {!Object} thing
 * @param {number} r How far it must be past an edge to wrap.
 * @param {number} dt
 */
export function move({ W, H }, thing, r, dt) {
  const wrap = (/** number */ v, /** number */ size) => v < -r ? size + r : v > size + r ? -r : v;
  thing.x = wrap(thing.x + thing.vx * dt, W);
  thing.y = wrap(thing.y + thing.vy * dt, H);
}

/**
 * @param {!Game} game
 * @return {boolean} Whether a shield protects the ship.
 */
export const guarded = ({ ship, powers }) => ship.shield > 0 || Boolean(powers.shield);

/** @param {!Game} game Its ship must exist. */
export function loseShip(game) {
  const { ship, cues } = game;
  explode(game, ship.x, ship.y, RED, 1);
  playAt(game, "lost", ship.x);
  game.ship = null;
  game.lives--;
  game.pause = 1.4;
  game.over = !game.lives;
  if (game.over) cues.music(null);
}
