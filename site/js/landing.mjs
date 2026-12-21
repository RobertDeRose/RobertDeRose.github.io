import projects from "./projects.mjs";
import { animateName, assembleTiles, ripple, tintLattice } from "./landing-effects.mjs";

const track = document.getElementById("track");
const story = document.getElementById("story");
const rail = document.getElementById("rail");
const template = document.getElementById("project");
const comb = document.querySelector(".comb");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const colors = [track.firstElementChild.style.getPropertyValue("--pc"), ...projects.map((p) => p.color)];
const total = String(projects.length).padStart(2, "0");

projects.forEach((project, i) => {
  const index = i + 1;
  const fragment = template.content.cloneNode(true);
  const panel = fragment.querySelector(".panel");
  const tile = fragment.querySelector(".hex");
  panel.style.setProperty("--pc", project.color);
  tile.style.setProperty("--hc", project.color);
  for (const label of fragment.querySelectorAll(".ghost, h2, b")) label.textContent = project.name;
  for (const image of fragment.querySelectorAll("img")) image.src = project.image;

  panel.querySelector(".num").textContent = `${String(index).padStart(2, "0")} / ${total} · ${project.group}`;
  panel.querySelector("p").textContent = project.description;
  panel.querySelector(".site").href = project.site;
  panel.querySelector(".code").href = project.code;
  const tags = panel.querySelector(".tags");
  for (const tag of project.tags) {
    const label = document.createElement("span");
    label.textContent = tag;
    tags.append(label);
  }
  panel.querySelector(".back").addEventListener("click", () => goTo(0));
  tile.addEventListener("pointerenter", () => pulse(tile, index, .8));
  tile.addEventListener("click", () => {
    pulse(tile, index, 1.5);
    goTo(index);
  });
  track.append(panel);
  comb.append(tile);
});

const panels = [...track.children];
const last = panels.length - 1;
const stops = [];
const WHEEL_GAP_MS = 120;
const WHEEL_NOISE_PX = 4;
let landed = 0;
let focusTarget = null;
let arrival = null;
let target = 0, lead = 0, position = 0;
let frame = 0, previousTime = 0;

/**
 * @param {!Element} element
 * @param {number} index
 * @param {number} speed
 */
function pulse(element, index, speed) {
  const rect = element.getBoundingClientRect();
  ripple(rect.left + rect.width / 2, rect.top + rect.height / 2, colors[index], speed);
}

/** @return {boolean} Whether CSS has stacked the panels. */
function stacked() {
  return getComputedStyle(track).flexDirection === "column";
}

/** @param {number} index Zero selects the introduction. */
function goTo(index) {
  arrival = null;
  const panel = panels[index];
  if (stacked()) {
    panel.scrollIntoView({ behavior: motion.matches ? "instant" : "smooth" });
    panel.querySelector("h1, h2").focus({ preventScroll: true });
    return;
  }
  focusTarget = index;
  stops[index].scrollIntoView({ behavior: "smooth" });
  if (!frame && target === index) render();
}

/** @return {number} Native scroll position in panels. */
function scrollPosition() {
  const { top, height } = story.getBoundingClientRect();
  const step = height / panels.length;
  const raw = Math.min(last, Math.max(0, -top / step));
  // The browser can round a navigation stop to a whole pixel.
  const nearest = Math.round(raw);
  return Math.abs(raw - nearest) * step < 1 ? nearest : raw;
}

/**
 * Advance one whole panel per gesture. Reversing direction is always allowed.
 * @param {!WheelEvent} event
 */
function stepProject(event) {
  if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey ||
      event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX) || stacked()) return;

  event.preventDefault();
  const direction = Math.sign(event.deltaY);
  const delta = Math.abs(event.deltaY);
  const now = performance.now();
  const current = Math.round(scrollPosition());
  if (arrival?.direction === direction && arrival.index === current) {
    const continuous = now - arrival.time < WHEEL_GAP_MS;
    // After a swipe slows, measure a new push from the smallest delta in its
    // tail so a plateau or small rebound doesn't advance another project.
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL;
    const noise = pixels && delta <= (arrival.tail ?? 0) + WHEEL_NOISE_PX;
    const fading = continuous && (delta < arrival.delta || noise);
    arrival.tail = fading && pixels ? Math.min(arrival.tail ?? delta, delta) : null;
    arrival.time = now;
    arrival.delta = delta;
    if (position !== current || fading) return;
  }

  const index = current + direction;
  if (!stops[index]) return;
  focusTarget = null;
  arrival = { index, direction, time: now, delta, tail: null };
  // Move the document directly, even when reversing before the next scroll event.
  window.scrollTo({ top: story.offsetTop + stops[index].offsetTop, behavior: "instant" });
}

/**
 * Two short easing passes soften the start and end of each wheel step.
 * @param {number} now Animation frame timestamp in milliseconds.
 */
function glide(now) {
  const elapsed = Math.max(0, now - previousTime);
  previousTime = now;
  const blend = 1 - Math.exp(-elapsed / 45);
  lead += (target - lead) * blend;
  position += (lead - position) * blend;
  if (Math.max(Math.abs(target - lead), Math.abs(target - position)) * innerWidth < .5) {
    position = lead = target;
    frame = 0;
  } else {
    frame = requestAnimationFrame(glide);
  }
  render();
}

/** @param {Event=} event Scroll, layout or motion preference change. */
function update(event) {
  const progress = stacked() ? null : scrollPosition();
  // Preserve the glide across resizes that keep the wheel destination.
  if (arrival && progress !== arrival.index) arrival = null;
  const snap = event?.type !== "scroll" && !arrival;
  if (snap) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  if (progress === null) {
    focusTarget = null;
    const mid = innerHeight / 2;
    const index = panels.findIndex((panel) => panel.getBoundingClientRect().bottom > mid);
    if (snap) panels.forEach((panel) => { panel.inert = false; });
    tintLattice(0, colors[Math.max(index, 0)]);
    return;
  }

  const index = Math.floor(progress);
  const f = progress - index;
  target = index + f * f * (3 - 2 * f);
  if (snap) {
    position = lead = target;
    render();
  } else if (!frame && position !== target) {
    previousTime = performance.now();
    frame = requestAnimationFrame(glide);
  }
}

/** Keeps the artwork, focus and navigation rail aligned with the visible panel. */
function render() {
  track.style.transform = `translate3d(${-position * 100}vw,0,0)`;
  const start = Math.floor(position);
  tintLattice(position, colors[start], colors[start + 1]);
  const active = Math.round(position);
  document.documentElement.style.setProperty("--c", colors[active]);

  // Making the outgoing panel inert can move focus to the document body.
  const focusedPanel = document.activeElement?.closest(".panel");
  const transferFocus = focusTarget === null && focusedPanel && focusedPanel !== panels[active];

  panels.forEach((panel, i) => {
    panel.inert = i !== active;
    const button = rail.children[i];
    if (i === active) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
    if (i === 0) return;
    const distance = position - i;
    const [dx, dy] = projects[i - 1].from;
    const t = Math.max(-1, Math.min(1, -distance));
    panel.querySelector(".ghost").style.transform = `translateX(${distance * 40}vw)`;
    panel.querySelector(".art").style.transform =
      `translate(${dx * t * 45}vw, ${dy * t * 85}vh) rotate(${t * (dx || dy) * -45}deg)`;
  });

  const settled = position === active;
  if (transferFocus || (settled && focusTarget === active)) {
    panels[active].querySelector("h1, h2").focus({ preventScroll: true });
    focusTarget = null;
  }
  if (settled && active !== landed) {
    landed = active;
    if (active) pulse(panels[active].querySelector(".art"), active, 1.3);
  }
}

function cancelFocusTransfer() {
  focusTarget = null;
}

animateName(colors);
if (projects.length) {
  story.style.setProperty("--panels", panels.length);
  panels.forEach((panel, i) => {
    const snap = document.createElement("div");
    snap.className = "snap";
    snap.style.top = `${i * 100}vh`;
    story.append(snap);
    stops.push(snap);

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = i === 0 ? "About" : projects[i - 1].name;
    button.addEventListener("click", () => goTo(i));
    rail.append(button);
  });

  addEventListener("wheel", stepProject, { passive: false });
  addEventListener("scroll", update, { passive: true });
  // A new focus choice takes priority over the destination of a smooth scroll.
  addEventListener("focusin", cancelFocusTransfer);
  // The track can still be catching up when native scrolling ends.
  addEventListener("scrollend", () => {
    if (target !== focusTarget) cancelFocusTransfer();
  });
  addEventListener("resize", update);
  motion.addEventListener("change", update);
  document.documentElement.classList.add("projects-ready");
  update();
  assembleTiles(comb);
}
