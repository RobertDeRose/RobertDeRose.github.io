// The rules of the easter egg: its waves, what the laser breaks, and what happens in each step.
import { BUG, bossPart, crawl, damageBoss, stepBoss, stepHazards, summonBoss } from "./asteroids-boss.mjs";
import { SLOW, launchShip, stepShip } from "./asteroids-ship.mjs";
import {
  RED, TAU, addRock, award, breakOpen, burst, explode, freshRound, guarded, jitter, loseShip, move, pick, playAt,
  refillLife, release,
} from "./asteroids-world.mjs";

/** @import {Game, Look, Pickup, Rock} from "./asteroids-world.mjs" */

const MAX_LIVES = 5, CHEAT_LIVES = 3;

/**
 * The first wave: the name bursts apart where the page shows it.
 * @param {!Game} game
 */
function scatterName(game) {
  const { glyphs, unit } = game;
  const cx = glyphs.reduce((sum, g) => sum + g.x, 0) / glyphs.length;
  const cy = glyphs.reduce((sum, g) => sum + g.y, 0) / glyphs.length;
  for (const g of glyphs) {
    const angle = Math.atan2(g.y - cy, g.x - cx) + jitter(1), speed = (500 + Math.random() * 500) * unit;
    addRock(game, g, { x: g.x, y: g.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      r: g.r, goal: 38 * unit * g.size, hp: 2, big: true });
  }
}

/**
 * @param {!Game} game
 * @param {!Look} look Letter.
 * @return {{x: number, y: number, r: number}} Where it belongs when the name lines up across the top.
 */
function formation({ glyphs, W, H, unit, time }, look) {
  const last = glyphs.length - 1 + glyphs[glyphs.length - 1].word;
  const gap = Math.min(64 * unit, W * .86 / last);
  return {
    x: W / 2 + (glyphs.indexOf(look) + look.word - last / 2) * gap + Math.sin(time * .8) * W * .03,
    y: Math.max(130, H * .2) + Math.sin(time * 2 + look.x * .02) * 8 * unit,
    r: Math.min(34 * unit, gap * .72),
  };
}

/**
 * Brings the letters back in formation, ready to dive.
 * @param {!Game} game
 */
function musterName(game) {
  game.diveClock = 2.6;
  for (const look of game.glyphs) {
    const { x, r } = formation(game, look);
    addRock(game, look, { x, y: -r * 2 - Math.random() * 160 * game.unit, vx: 0, vy: 0, a: 4 + Math.random() * 3, r, goal: r,
      hp: 2, big: true, waiting: true, warning: 0 });
  }
}

/**
 * Sends the project tiles in from an ellipse just outside the screen.
 * @param {!Game} game
 */
function sendTiles(game) {
  const { tiles, W, H, unit } = game;
  tiles.forEach((tile, i) => {
    const angle = TAU * i / tiles.length + jitter(.5), r = 60 * unit;
    addRock(game, tile, { x: W / 2 + Math.cos(angle) * (W / 2 + r), y: H / 2 + Math.sin(angle) * (H / 2 + r),
      vx: -Math.cos(angle) * 160 * unit, vy: -Math.sin(angle) * 160 * unit, r, goal: r, hp: 4, big: true });
  });
}

/** @param {!Game} game */
function startWave(game) {
  const { cues } = game;
  game.wave++;
  // The second wave belongs to the projects.
  if (game.wave === 2 && !game.tiles.length) game.wave++;
  if (game.wave > 1) refillLife(game);
  cues.music(["letters", "dive", "boss"][game.wave - 1]);
  if (game.wave === 1) {
    scatterName(game);
  } else if (game.wave === 2) {
    cues.announce("Second wave");
    musterName(game);
    sendTiles(game);
  } else {
    summonBoss(game);
  }
}

/**
 * Starts a new round. The clock keeps running, since the picture follows it.
 * @param {!Game} game
 */
export function start(game) {
  Object.assign(game, freshRound(game.colors));
  launchShip(game);
  startWave(game);
}

/**
 * The cheat code. It does nothing once the boss is there or the round is over.
 * @param {!Game} game
 */
export function skipToBoss(game) {
  if (game.over || game.boss) return;
  game.lives += CHEAT_LIVES;
  game.rocks = [];
  game.wave = 2;
  startWave(game);
}

/**
 * Keeps a letter in line until its warning glow ends, then throws it at the ship.
 * @param {!Game} game
 * @param {!Rock} rock
 * @param {number} dt
 */
function holdFormation(game, rock, dt) {
  const { ship, W, H, unit } = game, place = formation(game, rock.look), ease = 1 - Math.exp(-3 * dt);
  rock.x += (place.x - rock.x) * ease;
  rock.y += (place.y - rock.y) * ease;
  rock.a *= 1 - ease;
  rock.heat = Math.max(0, rock.heat - dt * 3);
  if (!rock.warning) return;
  rock.heat = 1;
  rock.x += jitter(7) * unit;
  rock.warning = Math.max(0, rock.warning - dt);
  if (rock.warning) return;
  playAt(game, "dive", rock.x);
  const angle = Math.atan2((ship?.y ?? H) - rock.y, (ship?.x ?? W / 2) - rock.x);
  Object.assign(rock, { waiting: false, hunt: 1.5, vx: Math.cos(angle) * 720 * unit, vy: Math.sin(angle) * 720 * unit,
    cruise: 460 * unit, goal: 38 * unit * rock.look.size });
}

/**
 * Picks the next letter to dive. Fewer letters dive faster.
 * @param {!Game} game
 * @param {number} dt
 */
function stepDives(game, dt) {
  const waiting = game.rocks.filter((rock) => rock.waiting && !rock.warning);
  if (!waiting.length || !game.ship || (game.diveClock -= dt) > 0) return;
  pick(waiting).warning = .7;
  game.diveClock = .7 + waiting.length * .08;
}

/**
 * Burns down an error's fuse, then throws it at the ship.
 * @param {!Game} game
 * @param {!Rock} rock
 * @param {number} dt
 */
function stepFuse({ ship, W, H, unit }, rock, dt) {
  rock.heat = 1;
  if ((rock.fuse -= dt) > 0) return;
  const angle = Math.atan2((ship?.y ?? H) - rock.y, (ship?.x ?? W / 2) - rock.x), speed = 560 * unit;
  Object.assign(rock, { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, cruise: 260 * unit });
}

/**
 * Bends a rock's path toward the ship, but not enough to follow a sharp turn.
 * @param {!Game} game
 * @param {!Rock} rock
 * @param {number} agility Radians per second.
 * @param {number} dt
 */
function chase({ ship }, rock, agility, dt) {
  const heading = Math.atan2(rock.vy, rock.vx), v = Math.hypot(rock.vx, rock.vy);
  const turn = Math.atan2(ship.y - rock.y, ship.x - rock.x) - heading;
  const bend = heading + Math.max(-agility, Math.min(agility, Math.atan2(Math.sin(turn), Math.cos(turn)) * 4)) * dt;
  rock.vx = Math.cos(bend) * v;
  rock.vy = Math.sin(bend) * v;
}

/**
 * @param {!Game} game
 * @param {!Rock} rock
 * @param {number} dt
 * @param {number} pace The same time as enemies feel it.
 */
function stepRock(game, rock, dt, pace) {
  if (rock.waiting) {
    holdFormation(game, rock, pace);
    return;
  }
  const { unit } = game, bug = rock.look === BUG;
  if (rock.hunt > 0 && (rock.hunt -= pace) <= 0) rock.cruise = 170 * unit;
  if (rock.fuse > 0) stepFuse(game, rock, pace);
  if (bug) crawl(game, rock, pace);
  const agility = rock.hunt > 0 ? 1.5 : rock.chase;
  if (agility && game.ship) chase(game, rock, agility, pace);
  const speed = Math.hypot(rock.vx, rock.vy) || 1;
  const cruise = rock.side ? 110 * unit : bug ? rock.cruise * (rock.dashing ? 1.9 : .12) : rock.cruise;
  const scale = (cruise + (speed - cruise) * Math.exp((bug ? -7 : -2.4) * pace)) / speed;
  rock.vx *= scale;
  rock.vy *= scale;
  rock.a = bug ? Math.atan2(rock.vy, rock.vx) : rock.a + rock.va * pace;
  rock.heat = Math.max(0, rock.heat - dt * 3);
  rock.r += (rock.goal * (1 - rock.far / 2) - rock.r) * (1 - Math.exp(-3 * dt));
  move(game, rock, rock.r * (rock.look.wide ?? 1), pace);
}

/**
 * Error messages are wide. Bugs inside the slab are out of reach.
 * @param {!Rock} rock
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

/**
 * @param {!Game} game
 * @param {!Rock} rock Rock in the laser.
 * @param {number} power
 */
function damage(game, rock, power) {
  const { rocks, unit } = game, { look, x, y, big } = rock;
  rock.heat = 1;
  rock.hp -= power;
  if (rock.hp > 0) {
    playAt(game, "hit", x);
    return;
  }
  playAt(game, "boom", x, { size: big ? .45 : .15 });
  rocks.splice(rocks.indexOf(rock), 1);
  award(game, big ? 50 : 100);
  explode(game, x, y, look.color, big ? .45 : .15);
  if (!big) return;
  if (look.powerup) release(game, look, x, y);
  else if (game.wave === 1) breakOpen(game, x, y);
  const pieces = look.powerup ? 3 : 2, turn = Math.random() * TAU;
  for (let i = 0; i < pieces; i++) {
    const angle = turn + TAU * i / pieces;
    addRock(game, look, { x, y, vx: Math.cos(angle) * 280 * unit, vy: Math.sin(angle) * 280 * unit, a: rock.a,
      r: rock.r * .7, goal: (look === BUG ? 17 : 24) * unit, cruise: (100 + Math.random() * 80) * unit });
  }
}

/**
 * Flies the laser pulses until they hit something or leave the screen.
 * @param {!Game} game
 * @param {number} dt
 */
function stepPulses(game, dt) {
  const { W, H, unit, hits } = game, reach = 12 * unit;
  game.pulses = game.pulses.filter((pulse) => {
    pulse.x += pulse.vx * dt;
    pulse.y += pulse.vy * dt;
    const { x, y, power } = pulse, rock = game.rocks.find((thing) => touches(thing, x, y, reach));
    const part = !rock && game.boss ? bossPart(game.boss, x, y, reach * .5) : null;
    if (!rock && !part) return x > -80 && x < W + 80 && y > -80 && y < H + 80;
    burst(game, x, y, RED, 6, 340);
    hits.push({ x, y, life: 1 });
    if (rock) damage(game, rock, power);
    else damageBoss(game, part, power, x);
    return false;
  });
  for (const hit of hits) hit.life -= dt * 7;
  game.hits = hits.filter((hit) => hit.life > 0);
}

/**
 * @param {!Game} game
 * @param {!Pickup} pickup Title that the ship has touched.
 */
function collect(game, { look, x, y }) {
  const { powers, cues } = game, { label, time } = look.powerup;
  cues.play(time ? "power" : "life");
  explode(game, x, y, look.color, .4);
  award(game, 250);
  cues.announce(label);
  if (!time) game.lives += game.lives < MAX_LIVES ? 1 : 0;
  else if (powers[look.power]) powers[look.power].left = time;
  else powers[look.power] = { left: time, color: look.color };
}

/**
 * Titles drift toward a nearby ship, which collects those that it touches.
 * @param {!Game} game
 * @param {number} dt
 */
function stepPickups(game, dt) {
  const { ship, unit } = game;
  const near = (/** !Pickup */ pickup, /** number */ reach) => Math.hypot(pickup.x - ship.x, pickup.y - ship.y) < reach;
  for (const pickup of game.pickups) {
    move(game, pickup, pickup.r, dt);
    if (!ship || !near(pickup, 240 * unit)) continue;
    pickup.x += (ship.x - pickup.x) * 2.2 * dt;
    pickup.y += (ship.y - pickup.y) * 2.2 * dt;
  }
  if (!ship) return;
  const touched = game.pickups.filter((pickup) => near(pickup, 75 * unit));
  game.pickups = game.pickups.filter((pickup) => !touched.includes(pickup));
  for (const pickup of touched) collect(game, pickup);
}

/**
 * Ages whatever wears off by itself.
 * @param {!Game} game
 * @param {number} dt
 */
function fade(game, dt) {
  const { powers, W, H } = game;
  for (const item of [...game.sparks, ...game.pickups]) item.life -= dt;
  game.sparks = game.sparks.filter((s) => s.life > 0);
  game.pickups = game.pickups.filter((p) => p.life > 0);
  for (const s of game.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; }
  for (const r of game.ripples) r.t += r.speed * dt;
  game.ripples = game.ripples.filter((r) => r.t < Math.max(W, H) * 1.3);
  for (const [name, power] of Object.entries(powers)) {
    if ((power.left -= dt) <= 0) delete powers[name];
  }
}

/**
 * After a pause, launches the next ship or makes the result final. The last ship's shots can still win until then.
 * @param {!Game} game
 */
function endPause(game) {
  if (game.over) {
    game.ended = true;
    game.pulses = [];
    if (game.won) game.cues.music("won");
    game.cues.end();
  } else if (!game.ship) {
    launchShip(game);
    game.cues.play("launch");
  }
}

/**
 * @param {!Game} game
 * @param {number} dt Seconds since the last step.
 */
export function step(game, dt) {
  game.time += dt;
  fade(game, dt);
  // Slow time holds back everything but the player.
  const pace = game.powers.stasis ? dt * SLOW : dt;
  stepDives(game, pace);
  for (const rock of game.rocks) stepRock(game, rock, dt, pace);
  if (game.ship) stepShip(game, dt);
  if (game.boss) {
    // Slow time doesn't slow the laser, so the eye must be ready for the next pulse as usual.
    game.boss.hurt -= dt;
    stepBoss(game, pace);
  }
  stepHazards(game, pace);
  game.glitch = Math.max(game.boss ? .14 : 0, game.glitch - dt * 1.4);
  stepPulses(game, dt);
  stepPickups(game, dt);
  const { ship } = game;
  if (ship && !guarded(game) && game.rocks.some((r) => r.far < .5 && touches(r, ship.x, ship.y, ship.r * .6))) loseShip(game);

  if (game.pause > 0) {
    game.pause -= dt;
    if (game.pause > 0) return;
    endPause(game);
  }
  if (!game.over && !game.boss && !game.rocks.length) startWave(game);
}
