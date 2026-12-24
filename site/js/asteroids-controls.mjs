// What the player wants in the easter egg's game, from the keyboard, the mouse or a finger.

const KEYS = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", Space: "fire",
};
// The Contra code.
const CHEAT = "ArrowUp ArrowUp ArrowDown ArrowDown ArrowLeft ArrowRight ArrowLeft ArrowRight KeyB KeyA".split(" ");
// Unused by the game, but they would scroll the page behind it.
const SCROLL_KEYS = ["PageUp", "PageDown", "Home", "End"];

/**
 * "held" has the actions whose keys are down. "x" and "y" are the pointer's place in the window, and "target" is what it
 * points at in the game. "rest" is how long the mouse has not moved. A finger or pen drags the ship, and "pull" is how far
 * the ship still has to follow it.
 * @typedef {{held: !Set<string>, x: number, y: number, target: {x: number, y: number}, rest: number, down: boolean,
 *     touch: boolean, dragging: boolean, pull: {x: number, y: number}}} Controls
 */

/** @return {!Controls} */
export const createControls = () => ({
  held: new Set(), x: 0, y: 0, target: { x: 0, y: 0 }, rest: Infinity, down: false, touch: false, dragging: false,
  pull: { x: 0, y: 0 },
});

/**
 * Keeps the controls up to date.
 * @param {!Controls} controls
 * @param {!EventTarget} target Usually the window.
 * @param {{cheat: function(), mute: function()}} actions What keys do right away.
 * @param {!AbortSignal} signal Stops listening.
 */
export function listen(controls, target, actions, signal) {
  const { held } = controls, pressed = new Set();
  let typed = [];
  const on = (/** string */ type, /** function(!Event) */ listener) => target.addEventListener(type, listener, { signal });

  on("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!event.repeat) typed = [...typed, event.code].slice(-CHEAT.length);
    if (typed.join() === CHEAT.join()) {
      typed = [];
      actions.cheat();
    }
    if (event.code === "KeyM" && !event.repeat) actions.mute();
    const action = KEYS[event.code];
    // Space presses a focused button, but holding it to shoot must not.
    if (action === "fire" && event.target.closest?.("button") && !event.repeat) return;
    if (!action && !SCROLL_KEYS.includes(event.code)) return;
    event.preventDefault();
    if (!action) return;
    pressed.add(event.code);
    held.add(action);
    controls.touch = false;
  });
  on("keyup", (event) => {
    pressed.delete(event.code);
    const action = KEYS[event.code];
    // An arrow key and a letter can ask for the same thing.
    if (![...pressed].some((code) => KEYS[code] === action)) held.delete(action);
  });
  on("blur", () => {
    pressed.clear();
    held.clear();
    controls.down = false;
  });

  const point = (/** !PointerEvent */ event) => {
    if (!event.isPrimary) return;
    const { clientX: x, clientY: y } = event;
    controls.touch = event.pointerType !== "mouse";
    if (controls.dragging) {
      controls.pull.x += x - controls.x;
      controls.pull.y += y - controls.y;
    }
    Object.assign(controls, { x, y, rest: controls.touch ? Infinity : 0 });
  };
  on("pointermove", point);
  on("pointerdown", (event) => {
    point(event);
    if (!event.isPrimary) return;
    if (controls.touch) controls.dragging = true;
    else if (!event.target.closest?.("button")) controls.down = true;
  });
  for (const type of ["pointerup", "pointercancel"]) {
    on(type, (event) => { if (event.isPrimary) controls.down = controls.dragging = false; });
  }
}
