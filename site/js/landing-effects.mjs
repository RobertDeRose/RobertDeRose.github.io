// Lattice: fixed hex grid, drifts at a third of the track speed, tinted by the current project.
const cv = document.getElementById("c"), ctx = cv.getContext("2d");
const R = 24, cellW = Math.sqrt(3) * R, cellH = 1.5 * R;
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let reduced = motion.matches;
let W, H;
const mouse = { x: -999, y: -999 }, ripples = [];
let tint = [111, 156, 255], pos = 0;
/**
 * @param {string} color Three- or six-digit CSS hex color.
 * @return {!Array<number>}
 */
function rgb(color) {
  const hex = color.slice(1);
  const value = parseInt(hex.length === 3 ? hex.replace(/./g, "$&$&") : hex, 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}
/**
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} speed
 */
export function ripple(x, y, color, speed) {
  if (ctx && !reduced) ripples.push({ x, y, t: 0, rgb: rgb(color), s: speed });
}

/**
 * @param {number} position Horizontal offset in panels.
 * @param {string} start
 * @param {string=} end
 */
export function tintLattice(position, start, end = start) {
  if (!ctx) return;
  pos = position;
  const a = rgb(start), b = rgb(end);
  tint = a.map((v, k) => Math.round(v + (b[k] - v) * (position % 1)));
  if (reduced) frame();
}

function size() {
  W = innerWidth;
  H = innerHeight;
  cv.width = W * devicePixelRatio;
  cv.height = H * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
}

/**
 * @param {number} x
 * @param {number} y
 * @param {number} r
 */
function hexPath(x, y, r) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const angle = Math.PI / 3 * k + Math.PI / 6;
    ctx.lineTo(x + r * Math.cos(angle), y + r * Math.sin(angle));
  }
  ctx.closePath();
}
let t = 0, covered = false, queued = 0;
function frame() {
  // Restarting must not leave a second loop running.
  cancelAnimationFrame(queued);
  if (covered) return;
  ctx.clearRect(0, 0, W, H);
  const shift = (pos * W / 3) % (cellW * 2);
  for (const r of ripples) r.t += 7 * r.s;
  while (ripples.length && ripples[0].t > Math.max(W, H) * 1.3) ripples.shift();
  for (let row = -1; row * cellH < H + R; row++) {
    for (let col = -2; col * cellW < W + cellW * 3; col++) {
      const x = col * cellW + (row & 1 ? cellW / 2 : 0) - shift, y = row * cellH;
      let a = .05 + .04 * Math.sin((x + shift) * .006 + y * .004 + t * .02), col3 = tint;
      const dm = Math.hypot(x - mouse.x, y - mouse.y);
      if (dm < 170) a += (1 - dm / 170) * .4;
      for (const r of ripples) {
        const d = Math.abs(Math.hypot(x - r.x, y - r.y) - r.t);
        if (d < 44) { a += (1 - d / 44) * Math.max(0, 1 - r.t / (Math.max(W, H) * 1.2)) * .85; col3 = r.rgb; }
      }
      ctx.strokeStyle = `rgba(${col3[0]},${col3[1]},${col3[2]},${Math.min(a, .9)})`;
      hexPath(x, y, R - 2); ctx.stroke();
    }
  }
  t++;
  if (!reduced) queued = requestAnimationFrame(frame);
}

/** @param {boolean} value Whether something hides the lattice, which pauses it. */
function cover(value) {
  const resume = covered && !value;
  covered = value;
  if (resume) frame();
}

motion.addEventListener("change", (event) => {
  reduced = event.matches;
  ripples.length = 0;
  if (ctx && !reduced) frame();
});
if (ctx) {
  size();
  addEventListener("resize", size);
  addEventListener("pointermove", e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  frame();
}

/**
 * Assembles each pair and trio of project tiles around the stationary portrait.
 * @param {!Element} comb Project grid.
 */
export function assembleTiles(comb) {
  if (reduced) return;

  // The upper pair curves around the portrait. The center slides into the gap last.
  const entrances = [
    [["-32vmax -68vh", "-155% -30vh", "-92% -35%"], "-22deg", 60],
    [["32vmax -68vh", "155% -30vh", "92% -35%"], "22deg", 150],
    [["-53vmax 56vh"], "-28deg", 240],
    [["0 55vh"], "0deg", 420],
    [["53vmax 56vh"], "28deg", 330],
  ];
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const flights = Array.from(comb.querySelectorAll("button"), (tile, i) => {
    const [path, rotate, delay] = entrances[i % entrances.length];
    const flight = tile.animate({
      translate: [...path, "0 0"],
      rotate: [rotate, "0deg"],
      scale: [.75, 1],
      opacity: [0, 1, 1, 1],
    }, { delay, duration: 1000, easing: "cubic-bezier(.24, .72, .25, 1)", fill: "backwards" });

    // Keep the click target under the pointer until release or drag-out.
    tile.addEventListener("pointerdown", () => {
      if (flight.playState === "running") flight.pause();
    }, options);
    const resume = () => {
      if (flight.playState === "paused") flight.play();
    };
    tile.addEventListener("pointerup", resume, options);
    tile.addEventListener("pointerleave", resume, options);
    tile.addEventListener("pointercancel", resume, options);
    return flight;
  });

  // A moving button should never carry the keyboard focus ring off screen.
  const settle = () => flights.forEach((flight) => flight.finish());
  comb.addEventListener("focusin", (event) => {
    if (event.target.matches(":focus-visible")) settle();
  }, options);
  motion.addEventListener("change", settle, options);
  Promise.allSettled(flights.map((flight) => flight.finished)).then(() => listeners.abort());
}

/**
 * Turns the name into a game of Asteroids on hover or a keyboard reply to the WarGames prompt.
 * @param {!Array<string>} colors Section colors.
 */
export function animateName(colors) {
  const h1 = document.querySelector(".intro h1");
  const chars = [];
  for (const word of h1.children) {
    const letters = Array.from(word.textContent, (character) => {
      const letter = document.createElement("span");
      letter.className = "ch";
      letter.textContent = character;
      return letter;
    });
    word.replaceChildren(...letters);
    chars.push(...letters);
  }
  const terminal = document.createElement("div");
  terminal.className = "terminal";
  terminal.setAttribute("role", "status");
  h1.after(terminal);
  // How long the name shakes before the game may start, and at most.
  const FUSE = 3000, PATIENCE = 15000;
  let state = "idle", starter = "", start = 0, raf = 0;
  let loading = null, play = null, session = null, typing = null;
  const timers = [];

  /**
   * Reveals the line visually while giving screen readers the whole message at once.
   * @param {string} text An empty line clears the terminal.
   */
  function typeLine(text) {
    if (terminal.textContent === text) return;
    typing?.cancel();
    terminal.textContent = text;
    if (!text) return;
    const { length } = text;
    typing = terminal.animate({ width: ["0", `${length}ch`] }, { duration: length * 35, easing: `steps(${length})` });
  }

  /** @param {boolean} transition Whether to ease the letters back into place. */
  function reset(transition) {
    state = "idle";
    session?.abort();
    cancelAnimationFrame(raf);
    for (const timer of timers) clearTimeout(timer);
    timers.length = 0;
    for (const c of chars) {
      c.classList.toggle("settle", transition);
      c.style.transform = "";
      c.style.opacity = "";
    }
  }

  /** @param {number} now */
  function shake(now) {
    if (state !== "shaking") return;
    // The game keeps loading, so the next attempt may find it ready.
    if (now - start > PATIENCE) return giveUp();
    const k = Math.min(1, (now - start) / FUSE), amp = 1 + k * k * 9;
    for (const c of chars) c.style.transform = `translate(${(Math.random() - .5) * amp}px,${(Math.random() - .5) * amp}px) rotate(${(Math.random() - .5) * amp * .8}deg)`;
    if (k > .2 && !loading) prepare();
    if (k >= 1 && play) return launch();
    raf = requestAnimationFrame(shake);
  }
  /** Loads the game. If that fails, a countdown that began in the meantime tries again. */
  function prepare() {
    const asked = start;
    loading = import("./asteroids.mjs").then((game) => game.load(chars, colors, discard, () => state === "shaking"))
      .then((ready) => { play = ready; })
      .catch(() => {
        loading = null;
        if (state === "shaking" && start === asked) giveUp();
      });
  }
  function launch() {
    state = "playing";
    session = new AbortController();
    const game = play(session.signal);
    cover(true);
    game.then(() => {
      cover(false);
      if (state === "playing") reform();
    });
  }
  /** Forgets a game whose graphics context was lost, so the next one is built afresh. */
  function discard() {
    loading = play = null;
  }
  /** Settles the name without a game. */
  function giveUp() {
    typeLine("");
    reset(true);
    rest();
  }
  /** Readies the name again. A pointer that is still on it must leave first. */
  function rest() {
    state = h1.matches(":hover") ? "spent" : "idle";
  }
  function reform() {
    chars.forEach((c, i) => {
      c.style.opacity = "0"; c.style.transform = "translate(0,-40px) scale(.4)";
      timers.push(setTimeout(() => {
        c.classList.add("settle");
        c.style.opacity = "1";
        c.style.transform = "";
      }, 500 + i * 60));
    });
    timers.push(setTimeout(() => {
      timers.length = 0;
      rest();
    }, 1000 + chars.length * 60));
  }
  /**
   * Starts to shake the name, unless it must stay still.
   * @param {string} by Either "key" or "pointer". A keyboard reply takes over a pointer countdown.
   */
  function ignite(by) {
    if (!ctx || reduced) return;
    starter = by;
    if (state === "shaking") return;
    state = "shaking"; start = performance.now();
    chars.forEach(c => c.classList.remove("settle"));
    raf = requestAnimationFrame(shake);
  }
  /** Lets Tab reach the name only when the game is available. */
  function invite() {
    h1.tabIndex = ctx && !reduced ? 0 : -1;
  }
  invite();
  motion.addEventListener("change", (event) => {
    invite();
    if (!event.matches) return;
    typeLine("");
    reset(false);
  });
  h1.addEventListener("focus", () => {
    if (h1.tabIndex === 0 && state !== "playing" && h1.matches(":focus-visible")) typeLine("SHALL WE PLAY A GAME? [Y/N]");
  });
  h1.addEventListener("keydown", (event) => {
    if (h1.tabIndex < 0 || state === "playing" || event.repeat || event.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "y" || key === "enter") {
      typeLine("LOVE TO. HOW ABOUT ASTEROIDS?");
      ignite("key");
    } else if (key === "n" || key === "escape") {
      giveUp();
    }
  });
  h1.addEventListener("blur", () => {
    typeLine("");
    if (state === "shaking" && starter === "key") reset(true);
  });
  h1.addEventListener("pointerenter", () => {
    if (state === "idle") ignite("pointer");
  });
  h1.addEventListener("pointerleave", () => {
    if (state === "spent") state = "idle";
    if (state === "shaking" && starter === "pointer") reset(true);
  });
}
