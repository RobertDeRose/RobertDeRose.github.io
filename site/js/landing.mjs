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
// Wheel events closer together than this belong to one gesture.
const WHEEL_GAP_MS = 120;
// A pixel delta this far above the gesture's smallest is a new push, not fading trackpad momentum.
const WHEEL_NOISE_PX = 4;
let landed = 0;
let focusTarget = null;

/**
 * The wheel gesture that last moved the page.
 * @typedef {{index: number, direction: number, time: number, minPixels: ?number}} WheelGesture
 */

/** @type {?WheelGesture} */
let gesture = null;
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
  gesture = null;
  const panel = panels[index];
  if (stacked()) {
    panel.scrollIntoView({ behavior: motion.matches ? "instant" : "smooth" });
    panel.querySelector("h1, h2").focus({ preventScroll: true });
    return;
  }
  focusTarget = index;
  scrollToStop(index, "smooth");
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
 * Records a wheel event on the current gesture and reports whether it continues
 * that gesture. Steady ticks belong to one gesture, even after the panel lands.
 * Only pixel input can signal a new push without a pause between events.
 * @param {!WheelGesture} current Gesture to update.
 * @param {?number} pixels Absolute pixel delta, or null for line and page input.
 * @param {number} now Event time in milliseconds.
 * @return {boolean} Whether the event continues the gesture.
 */
function continuesGesture(current, pixels, now) {
  const newPush = pixels !== null && current.minPixels !== null &&
    pixels > current.minPixels + WHEEL_NOISE_PX;
  const continuing = now - current.time < WHEEL_GAP_MS && !newPush;
  current.time = now;
  current.minPixels = continuing && pixels !== null
    ? Math.min(current.minPixels ?? pixels, pixels) : pixels;
  return continuing;
}

/**
 * Scrolls the document to a panel's navigation stop.
 * @param {number} index Panel index. Zero selects the introduction.
 * @param {string} behavior Scroll behavior: "smooth" or "instant".
 */
function scrollToStop(index, behavior) {
  window.scrollTo({ top: story.offsetTop + stops[index].offsetTop, behavior });
}

/**
 * Advances one whole panel per wheel gesture. Reversing direction is always
 * allowed. More input in the same direction waits for a pause or a new push.
 * @param {!WheelEvent} event Wheel event on the window.
 */
function stepProject(event) {
  if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey ||
      event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX) || stacked()) return;

  event.preventDefault();
  const direction = Math.sign(event.deltaY);
  const pixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? Math.abs(event.deltaY) : null;
  const now = performance.now();
  const current = Math.round(scrollPosition());
  if (gesture?.direction === direction && gesture.index === current &&
      (continuesGesture(gesture, pixels, now) || position !== current)) return;

  const index = current + direction;
  if (!stops[index]) return;
  focusTarget = null;
  gesture = { index, direction, time: now, minPixels: pixels };
  // Move the document directly, even when reversing before the next scroll event.
  scrollToStop(index, "instant");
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
  if (gesture && progress !== gesture.index) gesture = null;
  const snap = event?.type !== "scroll" && !gesture;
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
