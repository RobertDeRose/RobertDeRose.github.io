import projects from "./projects.mjs";
import { animateName, ripple, tintLattice } from "./landing-effects.mjs";

const track = document.getElementById("track");
const story = document.getElementById("story");
const rail = document.getElementById("rail");
const comb = document.getElementById("comb");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const colors = [track.firstElementChild.style.getPropertyValue("--pc"), ...projects.map((p) => p.color)];

track.insertAdjacentHTML("beforeend", projects.map((p, i) => `
  <div class="panel" style="--pc:${p.color}">
    <div class="ghost" aria-hidden="true">${p.name}</div>
    <div class="inner">
      <div>
        <div class="num">${String(i + 1).padStart(2, "0")} / ${String(projects.length).padStart(2, "0")} · ${p.group}</div>
        <h2 tabindex="-1">${p.name}</h2>
        <p>${p.description}</p>
        <div class="tags">${p.tags.map((tag) => `<span>${tag}</span>`).join("")}</div>
        <div class="cta"><a href="${p.site}">Project site</a><a href="${p.code}">View source</a></div>
        <button class="back" type="button">← All projects</button>
      </div>
      <div class="side">
        <div class="art"><span><img src="${p.image}" alt=""></span></div>
      </div>
    </div>
  </div>`).join(""));

const tiles = projects.map((p, i) => `
  <button class="hex" type="button" data-i="${i + 1}" style="--hc:${p.color}">
    <span><img src="${p.image}" alt=""><b>${p.name}</b></span>
  </button>`);
comb.innerHTML = `
  <div class="r"><div class="hex me" style="--hc:#ef4b5f">
    <span><img src="img/robborg.webp" alt="Robert DeRose, illustrated as a cyborg"></span>
  </div></div>
  <div class="r">${tiles.slice(0, 2).join("")}</div>
  <div class="r">${tiles.slice(2).join("")}</div>`;
rail.innerHTML = ["About", ...projects.map((p) => p.name)]
  .map((name, i) => `<button type="button" data-i="${i}">${name}</button>`).join("");

const panels = [...track.children];
const last = panels.length - 1;
let landed = 0;
let focusTarget = null;

panels.forEach((panel, i) => {
  const snap = document.createElement("div");
  snap.className = "snap";
  snap.style.top = `calc((100% - 100vh) * ${i / last})`;
  story.appendChild(snap);
  panel.querySelector(".back")?.addEventListener("click", () => goTo(0));
  rail.children[i].addEventListener("click", () => goTo(i));
});

for (const tile of comb.querySelectorAll("button.hex[data-i]")) {
  const index = Number(tile.dataset.i);
  tile.addEventListener("pointerenter", () => pulse(tile, index, .8));
  tile.addEventListener("click", () => {
    pulse(tile, index, 1.5);
    goTo(index);
  });
}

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

animateName(colors);
addEventListener("scroll", update, { passive: true });
addEventListener("scrollend", () => { focusTarget = null; });
addEventListener("resize", update);
motion.addEventListener("change", update);
update();
