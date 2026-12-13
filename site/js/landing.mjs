import projects from "./projects.mjs";
import { animateName, ripple, tintLattice } from "./landing-effects.mjs";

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
let landed = 0;
let focusTarget = null;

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
  const panel = panels[index];
  if (stacked()) {
    panel.scrollIntoView({ behavior: motion.matches ? "instant" : "smooth" });
    panel.querySelector("h1, h2").focus({ preventScroll: true });
    return;
  }
  focusTarget = index;
  const top = story.offsetTop + (story.offsetHeight - innerHeight) * index / last;
  window.scrollTo({ top, behavior: "smooth" });
  update();
}

/**
 * Holds each panel still at both ends of its transition.
 * @param {number} raw Scroll position in fractional panels.
 * @return {number} Eased panel position.
 */
function settle(raw) {
  const hold = .45;
  const index = Math.floor(raw);
  const f = Math.min(1, Math.max(0, (raw - index - hold / 2) / (1 - hold)));
  return index + f * f * (3 - 2 * f);
}

/** Keeps keyboard focus and the navigation rail on the visible panel. */
function update() {
  if (stacked()) {
    focusTarget = null;
    const mid = innerHeight / 2;
    const index = panels.findIndex((panel) => panel.getBoundingClientRect().bottom > mid);
    panels.forEach((panel) => { panel.inert = false; });
    tintLattice(0, colors[Math.max(index, 0)]);
    return;
  }

  const progress = -story.getBoundingClientRect().top / (story.offsetHeight - innerHeight);
  const position = settle(Math.min(1, Math.max(0, progress)) * last);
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
  panels.forEach((panel, i) => {
    const snap = document.createElement("div");
    snap.className = "snap";
    snap.style.top = `calc((100% - 100vh) * ${i / last})`;
    story.append(snap);

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = i === 0 ? "About" : projects[i - 1].name;
    button.addEventListener("click", () => goTo(i));
    rail.append(button);
  });

  addEventListener("scroll", update, { passive: true });
  // A new focus choice takes priority over the destination of a smooth scroll.
  addEventListener("focusin", cancelFocusTransfer);
  addEventListener("scrollend", cancelFocusTransfer);
  addEventListener("resize", update);
  motion.addEventListener("change", update);
  document.documentElement.classList.add("projects-ready");
  update();
}
