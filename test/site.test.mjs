import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { PDFDocument, PDFName } from "pdf-lib";
import { chromium } from "playwright-core";
import { PerspectiveCamera, Vector3 } from "three";
import { render } from "jsonresume-theme-hexways";
import { printWidth } from "../resume-theme/print.js";
import { createFloor } from "../site/js/asteroids-floor.mjs";

const local = { email: "file@example.test", phone: "+1 202 555 0110" };
const overrides = { RESUME_EMAIL: "override@example.test", RESUME_PHONE: "+1 202 555 0112" };

/**
 * Builds in a clean directory, even when the checkout has a real private résumé.
 * @param {!Object} t Node test context.
 * @return {!Object} Paths and a build helper with isolated contact inputs.
 */
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "resume-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const path of ["site", "scripts", "resume-theme", "resume.json", "projects.json"]) {
    cpSync(path, join(cwd, path), { recursive: true });
  }
  symlinkSync(resolve("node_modules"), join(cwd, "node_modules"), "dir");
  mkdirSync(join(cwd, "private"));
  const contact = join(cwd, "private/contact.json");
  const pdf = join(cwd, "private/Robert-DeRose-Resume.pdf");
  const dist = join(cwd, "dist");
  const build = (privatePdf, env = {}) => {
    execFileSync(process.execPath, ["scripts/build.mjs", ...(privatePdf ? ["--private"] : [])], {
      cwd,
      stdio: "pipe",
      env: { ...process.env, RESUME_EMAIL: "", RESUME_PHONE: "", CI: "", ...env },
    });
  };
  return { cwd, dist, contact, pdf, build };
}

/**
 * @param {string} path
 * @return {!Promise<!Array<string>>} Contact links in the actual PDF.
 */
async function links(path) {
  const doc = await PDFDocument.load(readFileSync(path));
  assert.ok(doc.getPageCount() <= 2);
  const annotations = doc.getPage(0).node.Annots().asArray();
  return annotations.map((ref) => {
    const action = doc.context.lookup(ref).lookup(PDFName.of("A"));
    return action?.lookup(PDFName.of("URI"))?.decodeText();
  }).filter((uri) => /^(mailto|tel):/.test(uri));
}

/**
 * Serves only built files through Playwright. External requests fail the test.
 * @param {!Object} t Node test context.
 * @param {string} dist
 * @return {!Promise<!Object>} Chrome page.
 */
async function openSite(t, dist) {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    // Lets the game run on machines without a GPU.
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://site.test") {
      errors.push(url.href);
      return route.abort();
    }
    return route.fulfill({ path: join(dist, url.pathname) });
  });
  t.after(() => assert.deepEqual(errors, []));
  return page;
}

/**
 * Waits until a panel is centered, active and at rest.
 * @param {!Object} page Chrome page.
 * @param {number} index Panel index. Zero is the introduction.
 * @return {!Promise<void>}
 */
async function centered(page, index) {
  await page.waitForFunction((i) => {
    const panel = document.querySelectorAll(".panel")[i];
    const art = panel.querySelector(".art");
    return !panel.inert && Math.abs(panel.getBoundingClientRect().left) < .01 &&
      document.querySelectorAll(".rail button")[i].hasAttribute("aria-current") &&
      (!art || new DOMMatrix(getComputedStyle(art).transform).isIdentity);
  }, index);
}

test("each highlight renders once in the right group, including edits", () => {
  const resume = JSON.parse(readFileSync("resume.json", "utf8"));
  const job = resume.work[0];
  job.highlights = job.highlights.map((_, index) => `Edited bullet ${index}`);
  const article = render(resume).match(/<article class="job">([\s\S]*?)<\/article>/)[1];
  const groups = article.split('<h4 class="era">').slice(1);
  assert.equal(groups.length, job.highlightGroups.length);
  for (const [i, group] of job.highlightGroups.entries()) {
    assert.ok(groups[i].startsWith(group.title));
    const items = [...groups[i].matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);
    assert.deepEqual(items, job.highlights.slice(group.start, job.highlightGroups[i + 1]?.start));
  }
  job.highlightGroups[0].start = 1;
  assert.throws(() => render(resume), /Invalid highlight group/);
});

test("private builds refresh changed inputs and reject missing contacts even with an old file", async (t) => {
  const { build, contact, dist, pdf } = fixture(t);
  writeFileSync(contact, JSON.stringify({ basics: local }));
  build(true);
  assert.deepEqual(await links(pdf), ["mailto:file@example.test", "tel:+12025550110"]);
  writeFileSync(contact, JSON.stringify({ basics: { ...local, email: "edit@example.test" } }));
  build(true);
  assert.deepEqual(await links(pdf), ["mailto:edit@example.test", "tel:+12025550110"]);
  build(true, { RESUME_PHONE: overrides.RESUME_PHONE });
  assert.deepEqual(await links(pdf), ["mailto:edit@example.test", "tel:+12025550112"]);
  rmSync(contact);
  assert.throws(() => build(true), /requires both email and phone/);
  assert.throws(() => build(true, { RESUME_EMAIL: local.email }), /requires both email and phone/);
  rmSync(pdf);
  build(true, overrides);
  assert.deepEqual(await links(pdf), ["mailto:override@example.test", "tel:+12025550112"]);
  assert.deepEqual(await links(join(dist, "resume.pdf")), []);
});

test("CI ignores local contacts and never writes a private PDF", (t) => {
  const { build, contact, dist, pdf } = fixture(t);
  writeFileSync(contact, JSON.stringify({ basics: local }));
  build(false, { CI: "true" });
  assert.equal(existsSync(pdf), false);
  assert.deepEqual(JSON.parse(readFileSync(join(dist, "resume-pdf.json"), "utf8")).slots, []);
  assert.throws(() => build(true, { CI: "true", ...overrides }), /outside CI/);
});

test("oversized contact values fail before a clipped PDF is written", (t) => {
  const { build, dist, pdf } = fixture(t);
  const email = "a".repeat(60) + "@" + "b".repeat(60) + "." + "c".repeat(60) + ".test";
  assert.throws(() => build(true, { ...overrides, RESUME_EMAIL: email }), /email.*printable width/i);
  assert.equal(existsSync(pdf), false);
  assert.throws(() => build(false, { RESUME_PHONE: "1".repeat(150) }), /phone.*printable width/i);
  assert.equal(existsSync(join(dist, "resume.pdf")), false);
});

test("revealed email fits a narrow screen", async (t) => {
  const { build, dist } = fixture(t);
  const email = "a".repeat(48) + "@example.test";
  build(false, { RESUME_EMAIL: email });
  const page = await openSite(t, dist);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("http://site.test/resume.html");
  await page.locator(".reveal").click();
  assert.equal(await page.locator('a[href^="mailto:"]').textContent(), email);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
});

test("long profile URLs wrap inside the print area without displacing contact links", async (t) => {
  const { build, cwd, dist, pdf } = fixture(t);
  const path = join(cwd, "resume.json");
  const resume = JSON.parse(readFileSync(path));
  resume.basics.profiles[0].url = "https://www.linkedin.com/in/" + "x".repeat(160);
  writeFileSync(path, JSON.stringify(resume));
  build(true, overrides);
  const page = await openSite(t, dist);
  await page.setViewportSize({ width: Math.ceil(printWidth), height: 2000 });
  await page.emulateMedia({ media: "print" });
  await page.goto("http://site.test/resume.html");
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.locator(".contact").evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), Math.ceil(printWidth));
  assert.deepEqual(await links(pdf), ["mailto:override@example.test", "tel:+12025550112"]);
});

test("a missing print font fails the build instead of changing typography", (t) => {
  const { build, cwd } = fixture(t);
  rmSync(join(cwd, "site/fonts/Anton-Regular.woff2"));
  assert.throws(() => build(false), /Failed to load print font: Anton/);
});

test("print, reveal, browser download and private PDF agree on overrides", async (t) => {
  const { build, contact, cwd, dist, pdf } = fixture(t);
  writeFileSync(contact, JSON.stringify({ basics: local }));
  build(true, overrides);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/resume.html");
  await page.locator(".photo").hover();
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".real")).opacity === "1");
  assert.equal(await page.locator("#hexface").getAttribute("title"), null);
  await page.locator(".reveal").click();
  assert.equal(await page.locator('a[href^="mailto:"]').textContent(), overrides.RESUME_EMAIL);
  const pending = page.waitForEvent("download");
  await page.locator("#pdf").click();
  const downloaded = join(cwd, "download.pdf");
  await (await pending).saveAs(downloaded);
  assert.deepEqual(await links(downloaded), ["mailto:override@example.test", "tel:+12025550112"]);
  assert.deepEqual(readFileSync(downloaded), readFileSync(pdf));
  assert.deepEqual(await links(join(dist, "resume.pdf")), []);

  await page.route("**/resume-pdf.json", (route) => route.fulfill({ status: 404 }));
  await page.evaluate(() => { window.print = () => { window.printed = true; }; });
  await page.locator("#pdf").click();
  await page.waitForFunction(() => window.printed);
  assert.ok(await page.locator("#pdf").isEnabled());

  const screen = await page.locator(".job li").allTextContents();
  await page.emulateMedia({ media: "print" });
  assert.deepEqual(await page.locator(".job li:visible").allTextContents(), screen);
  assert.equal(await page.locator('a[href^="mailto:"]:visible').count(), 0);
  assert.equal(await page.locator(".pc:visible").count(), 2);
  assert.equal(await page.locator(".skill-list").evaluate((el) =>
    getComputedStyle(el).gridTemplateColumns.split(" ").length), 3);
  const zoom = () => page.locator(".page").evaluate((el) => Number(getComputedStyle(el).zoom));
  await page.setViewportSize({ width: 725, height: 1000 });
  const letter = await zoom();
  await page.setViewportSize({ width: 677, height: 1000 });
  assert.ok(await zoom() < letter);
});

test("the middle initial spans both rows on the right while the heading reads in name order", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/index.html");
  await page.evaluate(() => document.fonts.ready);
  const name = JSON.parse(readFileSync("resume.json", "utf8")).basics.name;
  const heading = page.getByRole("heading", { level: 1, name, exact: true });
  assert.equal(await heading.textContent(), name);

  for (const width of [320, 761, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [first, initial, last] = await heading.evaluate((h1) =>
      Array.from(h1.children, (word) => word.getBoundingClientRect().toJSON()));
    assert.ok(initial.left >= Math.max(first.right, last.right) && initial.right <= width);
    assert.ok(Math.abs(initial.top - first.top) < 2);
    assert.ok(Math.abs(initial.bottom - last.bottom) < 2);
  }
});

test("enabling reduced motion restores the name mid-animation", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/index.html");
  const name = page.locator(".intro h1");
  await name.hover();
  // Wait until the letters move further than the initial shake.
  await page.waitForFunction(() => [...document.querySelectorAll("h1 .ch")].some((letter) =>
    Math.abs(new DOMMatrix(getComputedStyle(letter).transform).m42) > 2));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !document.querySelector(".panel[inert]"));
  assert.ok(await name.locator(".ch").evaluateAll((letters) => letters.every((letter) => {
    const style = getComputedStyle(letter);
    return style.transform === "none" && style.opacity === "1";
  })));

  await page.mouse.move(0, 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await name.hover();
  await page.waitForFunction(() => getComputedStyle(document.querySelector("h1 .ch")).transform !== "none");
});

/**
 * Waits until the game has closed and the name is back in place.
 * @param {!Object} page Chrome page.
 * @return {!Promise<!Object>}
 */
function restored(page) {
  return page.waitForFunction(() =>
    !document.querySelector("dialog") &&
    getComputedStyle(document.querySelector(".story")).opacity === "1" &&
    [...document.querySelectorAll("h1 .ch")].every((letter) => {
      const style = getComputedStyle(letter);
      return new DOMMatrix(style.transform).isIdentity && style.opacity === "1";
    }));
}

test("hovering the name starts a game that gives the page back", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/index.html");
  page.setDefaultTimeout(30000);
  const name = page.locator(".intro h1"), game = page.locator("dialog.game");

  const link = page.locator(".bio nav a").first();
  await link.focus();
  await name.hover();
  await game.waitFor();
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".story")).visibility === "hidden");
  await page.keyboard.press("PageDown");
  await page.mouse.wheel(0, 200);
  // The ship aims for a player without a mouse in hand.
  await page.keyboard.down("Space");
  await page.keyboard.down("ArrowLeft");
  await page.waitForFunction(() => document.querySelector(".score").textContent !== "0");
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.up("Space");
  assert.equal(await page.evaluate(() => scrollY), 0);
  // M turns the sound off and on.
  await page.keyboard.press("m");
  await page.getByRole("button", { name: "Unmute" }).click();
  await page.getByRole("button", { name: /^Mute/ }).waitFor();
  // The cheat code skips to the final boss with three extra lives.
  assert.ok(await page.locator(".boss").isHidden());
  await page.getByRole("img", { name: "Lives: 3" }).waitFor();
  for (const key of ["Up", "Up", "Down", "Down", "Left", "Right", "Left", "Right"]) await page.keyboard.press(`Arrow${key}`);
  await page.keyboard.press("b");
  await page.keyboard.press("a");
  await page.locator(".boss").waitFor();
  await page.waitForFunction(() => document.querySelector(".log").textContent.includes("Kernel panic"));
  await page.getByRole("img", { name: "Lives: 6" }).waitFor();
  await page.keyboard.press("Escape");
  await restored(page);
  assert.ok(await link.evaluate((element) => element === document.activeElement));

  await page.mouse.move(0, 0);
  await name.hover();
  await game.waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await restored(page);
  assert.ok(await link.evaluate((element) => element === document.activeElement));
});

test("Tab invites a game immediately and N or Escape can decline it", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.clock.install();
  await page.goto("http://site.test/index.html");
  const terminal = page.locator(".terminal"), name = page.locator(".intro h1");
  const question = "SHALL WE PLAY A GAME? [Y/N]";
  await page.keyboard.press("Tab");
  assert.equal(await terminal.textContent(), question);
  await page.keyboard.press("Control+y");
  await name.hover();
  await page.mouse.move(0, 0);
  assert.equal(await terminal.textContent(), question);
  await page.keyboard.press("n");
  assert.equal(await terminal.textContent(), "");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await terminal.textContent(), question);
  await page.keyboard.press("Y");
  assert.equal(await terminal.textContent(), "LOVE TO. HOW ABOUT ASTEROIDS?");
  await page.waitForFunction(() => document.querySelector("h1 .ch").style.transform);
  await page.keyboard.press("Escape");
  await restored(page);
  assert.equal(await terminal.textContent(), "");
  assert.ok(await name.evaluate((element) => element === document.activeElement));
  await page.clock.fastForward(3500);
  assert.equal(await page.locator("dialog.game").count(), 0);
});

test("Y and Enter on the focused name start the game", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  await page.goto("http://site.test/index.html");
  const name = page.locator(".intro h1"), game = page.locator("dialog.game");
  const focused = () => name.evaluate((element) => element === document.activeElement);

  await page.keyboard.press("Tab");
  assert.ok(await focused());
  // Moving on stops the countdown, even with the pointer on the name.
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("h1 .ch").style.transform);
  await name.hover();
  await page.keyboard.press("Tab");
  await restored(page);
  await page.waitForTimeout(3500);
  assert.equal(await game.count(), 0);
  await page.mouse.move(0, 0);

  // The question fits above the name and disappears when focus moves on.
  const terminal = page.locator(".terminal");
  assert.equal(await terminal.textContent(), "");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await terminal.textContent(), "SHALL WE PLAY A GAME? [Y/N]");
  // Ignore the blinking cursor, which runs until the line clears.
  const duration = await terminal.evaluate(async (line) => {
    const typing = line.getAnimations().find((animation) => animation.effect.getTiming().iterations === 1);
    await typing?.finished;
    return typing?.effect.getTiming().duration ?? 0;
  });
  assert.ok(duration <= 1000, "The question should finish typing within a second");
  for (const [width, height] of [[320, 640], [1366, 520], [1366, 550], [1366, 900]]) {
    await page.setViewportSize({ width, height });
    const box = await terminal.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height < (await name.boundingBox()).y,
      `The question is cut off at ${width}x${height}`);
  }
  await page.keyboard.press("Tab");
  assert.equal(await terminal.textContent(), "");

  await page.keyboard.press("Shift+Tab");
  for (const key of ["y", "Enter"]) {
    if (key === "Enter") await name.hover();
    await page.keyboard.press(key);
    assert.equal(await terminal.textContent(), "LOVE TO. HOW ABOUT ASTEROIDS?");
    // The pointer cannot stop a keyboard launch.
    await name.hover();
    await page.mouse.move(0, 0);
    await game.waitFor();
    await page.keyboard.press("Escape");
    await restored(page);
    assert.ok(await focused());
    // The name accepts another reply once its last letter has landed.
    await page.waitForTimeout(500);
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => document.querySelector(".intro h1").tabIndex === -1);
});

test("the page comes back if the game cannot open", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  await page.addInitScript(() => {
    HTMLDialogElement.prototype.showModal = () => {
      globalThis.refused = true;
      throw new Error("No dialogs here");
    };
  });
  await page.goto("http://site.test/index.html");
  await page.locator(".intro h1").hover();
  await page.waitForFunction(() => globalThis.refused);
  await restored(page);
});

/**
 * Opens a game whose state the test can read and change as "game".
 * @param {!Object} t Node test context.
 * @param {!Object} viewport
 * @return {!Promise<!Object>} Chrome page.
 */
async function openGame(t, viewport) {
  const { cwd, build, dist } = fixture(t);
  const path = join(cwd, "site/js/asteroids.mjs"), text = readFileSync(path, "utf8"), render = "view.render(game,";
  assert.ok(text.includes(render));
  writeFileSync(path, text.replace(render, "view.render(globalThis.game = game,"));
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  await page.setViewportSize(viewport);
  await page.goto("http://site.test/index.html");
  await page.locator(".intro h1").hover();
  await page.waitForFunction(() => globalThis.game);
  return page;
}

test("shots hit what the pointer is on while the camera leans, and a broken frame gives the page back", async (t) => {
  const page = await openGame(t, { width: 1440, height: 520 });
  await page.evaluate(() => {
    const { ship, rocks } = game;
    Object.assign(ship, { x: 1296, y: 52, vx: 0, vy: 0, shield: Infinity });
    rocks.length = 1;
    Object.assign(rocks[0], { x: 1296, y: 260, vx: 0, vy: 0, va: 0, cruise: 0, r: 16, goal: 16, hp: 1 });
  });
  // Once the camera has followed the ship to the corner, the letter appears about 54 pixels to the right of its place.
  await page.waitForTimeout(4000);
  await page.mouse.move(1350, 264);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector(".score").textContent !== "0", null, { timeout: 5000 });
  await page.mouse.up();

  await page.evaluate(() => { game.rocks.push({ look: { text: "no such letter" } }); });
  await restored(page);
});

test("the readings and the result follow the game", async (t) => {
  const page = await openGame(t, { width: 1366, height: 900 });
  const health = page.locator(".boss"), score = page.locator(".score"), help = page.locator(".help");
  assert.ok(await help.isVisible());
  assert.ok(await health.isHidden());
  for (const key of ["Up", "Up", "Down", "Down", "Left", "Right", "Left", "Right"]) await page.keyboard.press(`Arrow${key}`);
  await page.keyboard.press("b");
  await page.keyboard.press("a");
  await health.waitFor();
  assert.ok(await help.isHidden());
  await page.getByRole("img", { name: "Lives: 6" }).waitFor();
  assert.match(await page.locator(".log").textContent(), /Kernel panic - not syncing/);

  await page.evaluate(() => {
    const { boss, ship, pickups } = game;
    ship.shield = Infinity;
    const look = { name: "Fast", color: "#fff", power: "overclock", powerup: { label: "Double damage", time: 1 } };
    pickups.push({ look, powerup: true, x: ship.x, y: ship.y, vx: 0, vy: 0, r: 50, life: Infinity });
    for (const block of boss.blocks) block.hp = 0;
    Object.assign(boss, { exposed: true, hp: 1 });
  });
  const power = page.locator(".powers span");
  await power.waitFor();
  assert.equal(await power.textContent(), "Double damage");
  await power.waitFor({ state: "detached" });
  await page.keyboard.down("Space");
  await page.getByRole("heading", { name: "Bugs fixed" }).waitFor();
  await page.keyboard.up("Space");
  assert.ok(await health.isHidden());
  assert.equal(await page.locator(".card p").textContent(), `${await score.textContent()} points`);

  await page.getByRole("button", { name: "Play again" }).click();
  await page.getByRole("img", { name: "Lives: 3" }).waitFor();
  assert.equal(await score.textContent(), "0");
  assert.equal(await page.locator(".card").textContent(), "");

  await page.evaluate(() => {
    const { ship, rocks } = game;
    game.lives = 1;
    ship.shield = 0;
    Object.assign(rocks[0], { x: ship.x, y: ship.y, vx: 0, vy: 0 });
  });
  await page.getByRole("heading", { name: "Game over" }).waitFor();
  await page.getByRole("button", { name: "Back to the site" }).click();
  await restored(page);
});

test("the game's floor fills wide, short windows and stays small", () => {
  for (const [width, height] of [[1440, 900], [2560, 500], [1920, 360], [3440, 400], [1440, 269], [1440, 200], [1920, 60], [1920, 1]]) {
    const camera = new PerspectiveCamera(40, width / height, 10, 8000);
    camera.position.z = height / 2 / Math.tan(Math.PI / 9);
    camera.updateProjectionMatrix();
    const floor = createFloor({ environment: { mipmaps: [] }, environmentIntensity: 1 }, camera, .16, "#fff");
    floor.lay(width, height);
    const tiles = floor.mesh.geometry.getAttribute("cell"), { count } = tiles, { z } = camera.position;
    assert.ok(count > 1000 && count < 150000, `${width}x${height} has ${count} tiles`);
    // The floor ends early in even flatter windows.
    if (width > height * 9) continue;

    // Look along the edges of the view while the camera leans and the floor tilts. There must be a tile wherever they meet.
    const rowHeight = 57, colWidth = 38 * Math.sqrt(3), drop = 240, bottom = -height * (1 + drop / z) / 2, widest = new Map();
    for (let i = 0; i < count; i++) {
      const row = Math.round(tiles.getY(i) / rowHeight);
      widest.set(row, Math.max(widest.get(row) ?? 0, tiles.getX(i)));
    }
    let gaps = 0;
    for (const tilt of [0, .25, .5, .75, 1]) {
      const angle = floor.slope(tilt);
      const above = (point) => (point.y - bottom) * Math.sin(angle) + (point.z + drop) * Math.cos(angle);
      for (const side of [0, .25, .5, .75, 1]) {
        for (const up of [-1, 0, 1]) {
          camera.position.set(width / 2 * .16 * side, height / 2 * .16 * up, z);
          camera.lookAt(0, 0, 0);
          camera.updateMatrixWorld();
          for (let i = -20; i <= 20; i++) {
            for (const [x, y] of [[i / 20, -1], [i / 20, 1], [-1, i / 20], [1, i / 20]]) {
              const end = new Vector3(x, y, 1).unproject(camera), from = above(camera.position), to = above(end);
              if (to > 0) continue;
              const point = camera.position.clone().lerp(end, from / (from - to));
              const row = Math.round((bottom + (point.y - bottom) / Math.cos(angle)) / rowHeight);
              if (!(Math.abs(point.x) <= widest.get(row) + colWidth / 2)) gaps++;
            }
          }
        }
      }
    }
    assert.equal(gaps, 0, `${width}x${height} has gaps`);
  }
});

test("the name settles if the game cannot load", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.route("**/asteroids.mjs", (route) => route.abort());
  await page.goto("http://site.test/index.html");
  await page.locator(".intro h1").hover();
  await page.waitForSelector("h1 .ch.settle");
  assert.equal(await page.locator("dialog").count(), 0);
});

test("the game follows the name in the heading", async (t) => {
  const { cwd, build, dist } = fixture(t);
  const path = join(cwd, "site/index.html"), text = readFileSync(path, "utf8");
  // This name has new letters and no A.
  const from = '<span>Robert</span> <span class="initial outline">A</span> ';
  assert.ok(text.includes(from));
  writeFileSync(path, text.replace(from, "<span>Fizz</span> "));
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  await page.goto("http://site.test/index.html");
  await page.locator(".intro h1").hover();
  const game = page.locator("dialog.game");
  await game.waitFor();
  // It closes if it cannot draw a letter.
  await page.waitForTimeout(1000);
  assert.equal(await game.count(), 1);
});

test("leaving while the game loads keeps it off the graphics card", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  await page.addInitScript(() => {
    globalThis.contexts = 0;
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (type, ...options) {
      if (type.startsWith("webgl")) globalThis.contexts++;
      return getContext.call(this, type, ...options);
    };
  });
  const code = Promise.withResolvers(), asked = Promise.withResolvers();
  await page.route("**/asteroids.mjs", async (route) => {
    asked.resolve();
    await code.promise;
    await route.fallback();
  });
  await page.goto("http://site.test/index.html");
  const name = page.locator(".intro h1");
  await name.hover();
  await asked.promise;
  await page.mouse.move(0, 0);
  await restored(page);
  code.resolve();
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => globalThis.contexts), 0);
  await name.hover();
  await page.locator("dialog.game").waitFor();
});

test("the game waits for the portrait", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  const image = Promise.withResolvers();
  await page.route("**/img/robborg.webp", async (route) => {
    await image.promise;
    await route.fallback();
  });
  await page.goto("http://site.test/index.html", { waitUntil: "domcontentloaded" });
  await page.locator(".intro h1").hover();
  await page.waitForTimeout(5000);
  assert.equal(await page.locator("dialog").count(), 0);
  image.resolve();
  await page.locator("dialog.game").waitFor();
});

for (const [what, path] of [["portrait", "img/robborg.webp"], ["game", "js/asteroids.mjs"]]) {
  test(`the name settles if the ${what} hangs and the next hover tries again`, async (t) => {
    const { build, dist } = fixture(t);
    build(false);
    const page = await openSite(t, dist);
    page.setDefaultTimeout(30000);
    await page.clock.install();
    const file = Promise.withResolvers();
    await page.route(`**/${path}`, async (route) => {
      await file.promise;
      await route.fallback();
    });
    await page.goto("http://site.test/index.html", { waitUntil: "domcontentloaded" });
    const name = page.locator(".intro h1"), game = page.locator("dialog.game");
    await name.hover();
    await page.waitForTimeout(1500);
    await page.clock.fastForward(15000);
    await page.waitForSelector("h1 .ch.settle");
    assert.equal(await game.count(), 0);
    file.resolve();
    await page.mouse.move(0, 0);
    await name.hover();
    await game.waitFor();
  });
}

test("a new countdown has its own time, however long an earlier one has waited", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  await page.clock.install();
  const image = Promise.withResolvers();
  await page.route("**/img/robborg.webp", async (route) => {
    await image.promise;
    await route.fallback();
  });
  await page.goto("http://site.test/index.html", { waitUntil: "domcontentloaded" });
  const name = page.locator(".intro h1");
  await name.hover();
  await page.waitForTimeout(1500);
  await page.clock.fastForward(8000);
  await page.mouse.move(0, 0);
  await restored(page);
  await name.hover();
  await page.waitForTimeout(500);
  await page.clock.fastForward(10000);
  await page.waitForTimeout(500);
  assert.equal(await page.locator("h1 .ch.settle").count(), 0);
  image.resolve();
  await page.locator("dialog.game").waitFor();
});

test("a game that is ready does not start once its time is up", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  await page.clock.install();
  await page.goto("http://site.test/index.html");
  const name = page.locator(".intro h1"), game = page.locator("dialog.game");
  await name.hover();
  await game.waitFor();
  await page.keyboard.press("Escape");
  await restored(page);
  await page.waitForTimeout(500);
  await page.mouse.move(0, 0);
  await name.hover();
  await page.waitForTimeout(500);
  // A hidden tab draws no frames, so the next one can come long after the last.
  await page.clock.fastForward(16000);
  await page.waitForTimeout(500);
  assert.equal(await game.count(), 0);
  await page.mouse.move(0, 0);
  await name.hover();
  await game.waitFor();
});

test("losing the graphics context settles the name and the next hover starts afresh", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  page.setDefaultTimeout(30000);
  // Shaders never finish compiling while "stuck" is set. Not every browser has the extension that reports it.
  await page.addInitScript(() => {
    globalThis.stuck = true;
    const COMPLETION_STATUS_KHR = 0x91B1, context = WebGL2RenderingContext.prototype;
    const { getExtension, getProgramParameter } = context;
    context.getExtension = function (name) {
      return name === "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR } : getExtension.call(this, name);
    };
    context.getProgramParameter = function (program, name) {
      globalThis.gl = this;
      if (name !== COMPLETION_STATUS_KHR) return getProgramParameter.call(this, program, name);
      globalThis.compiling = true;
      return !globalThis.stuck;
    };
  });
  const lose = () => page.evaluate(() => globalThis.gl.getExtension("WEBGL_lose_context").loseContext());
  await page.goto("http://site.test/index.html");
  const name = page.locator(".intro h1"), game = page.locator("dialog.game");

  await name.hover();
  await page.waitForFunction(() => globalThis.compiling);
  await lose();
  await page.waitForSelector("h1 .ch.settle");
  assert.equal(await game.count(), 0);

  await page.evaluate(() => { globalThis.stuck = false; });
  for (let visit = 0; visit < 2; visit++) {
    await page.mouse.move(0, 0);
    await name.hover();
    await game.waitFor();
    assert.equal(await page.evaluate(() => document.querySelector(".game canvas").getContext("webgl2").isContextLost()), false);
    await lose();
    await restored(page);
  }
});

test("reduced motion skips the portrait animation while the image is loading", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  const image = Promise.withResolvers();
  await page.route("**/img/avatar.webp", async (route) => {
    await image.promise;
    await route.fallback();
  });
  await page.goto("http://site.test/resume.html", { waitUntil: "domcontentloaded" });
  const avatar = page.locator("#avatar");
  assert.equal(await avatar.evaluate((img) => img.complete), false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  image.resolve();
  await avatar.evaluate((img) => img.decode());
  assert.equal(await page.locator(".photo.mosaic").count(), 0);
  assert.equal(await avatar.evaluate((img) => getComputedStyle(img).opacity), "1");
});

test("reduced motion finishes the portrait and pauses the résumé background", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  // Pause before navigation so slow image decoding cannot consume the animation.
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  await page.goto("http://site.test/resume.html");
  await page.locator(".photo.mosaic").waitFor({ state: "attached" });
  const moving = async (selector) => {
    const snapshot = () => page.locator(selector).evaluate((canvas) => canvas.toDataURL());
    const before = await snapshot();
    await page.clock.runFor(80);
    return (await snapshot()) !== before;
  };

  await page.clock.runFor(200);
  assert.ok(await moving("#hexface"));
  assert.ok(await moving("#lattice"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator(".photo.ready").waitFor({ state: "attached" });
  assert.equal(await moving("#hexface"), false);
  assert.equal(await page.locator("#avatar").evaluate((img) => getComputedStyle(img).opacity), "1");
  assert.equal(await moving("#lattice"), false);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  assert.ok(await moving("#lattice"));
  assert.equal(await moving("#hexface"), false);
});

test("résumé projects respect screen and print visibility", async (t) => {
  const { build, cwd, dist } = fixture(t);
  const path = join(cwd, "resume.json");
  const resume = JSON.parse(readFileSync(path));
  resume.projects = [
    { name: "Screen", webOnly: true },
    { name: "Print", printOnly: true },
    { name: "Shared" },
  ];
  writeFileSync(join(cwd, "projects.json"), "[]");
  writeFileSync(path, JSON.stringify(resume));
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/resume.html");
  const titles = page.locator(".picks h3:visible");
  assert.deepEqual(await titles.allTextContents(), ["Screen", "Shared"]);
  await page.emulateMedia({ media: "print" });
  assert.deepEqual(await titles.allTextContents(), ["Print", "Shared"]);
});

test("project colors and literal text survive the build", async (t) => {
  const { build, cwd, dist } = fixture(t);
  const projects = JSON.parse(readFileSync(join(cwd, "projects.json"), "utf8"));
  const resume = JSON.parse(readFileSync(join(cwd, "resume.json"), "utf8"));
  const first = projects[0];
  first.title = "C <Tools>";
  first.group = "Tools &amp; libraries";
  first.description = "Include <stdio.h> in your program.";
  first.tags = ["<vector>", "a & b"];
  resume.projects.find((p) => p.name === first.project).color = "#aBc";
  writeFileSync(join(cwd, "projects.json"), JSON.stringify(projects));
  writeFileSync(join(cwd, "resume.json"), JSON.stringify(resume));
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/index.html");

  await t.test("names, descriptions and tags render as plain text", async () => {
    const panel = page.locator(".panel").nth(1);
    assert.equal(await panel.locator("p").textContent(), first.description);
    assert.deepEqual(await panel.locator(".tags span").allTextContents(), first.tags);
    assert.ok((await panel.locator(".num").textContent()).endsWith(first.group));
    for (const selector of ["h2", ".ghost", "button.hex b", ".rail button:nth-child(2)"]) {
      assert.equal(await page.locator(selector).first().textContent(), first.title);
    }
  });

  await t.test("the lattice matches three- and six-digit project colors", async () => {
    for (const i of [1, 2]) {
      await page.locator(".snap").nth(i).evaluate((snap) => snap.scrollIntoView());
      // The lattice blends the two colors until the panel reaches its destination.
      await page.waitForFunction((i) => {
        const panel = document.querySelectorAll(".panel")[i];
        return !panel.inert && Math.abs(panel.getBoundingClientRect().left) < .01;
      }, i);
      const colors = await page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const label = document.querySelector(".panel:not([inert]) .num");
        const stroke = document.querySelector("#c").getContext("2d").strokeStyle;
        return [getComputedStyle(label).color, stroke].map((value) => value.match(/\d+/g).slice(0, 3));
      });
      assert.deepEqual(colors[0], colors[1]);
    }
  });
});

test("flying tiles accept clicks and settle for keyboard focus or reduced motion", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  // Freeze the entrance before navigation finishes so slow image loads cannot hide it.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const grid = document.querySelector(".comb");
      for (const animation of grid.getAnimations({ subtree: true })) animation.pause();
    });
  });
  const pausedTiles = () => page.locator(".comb .hex").evaluateAll((tiles) =>
    tiles.filter((tile) => tile.getAnimations().some((a) => a.playState === "paused"))
      .map((tile) => tile.textContent));

  await page.goto("http://site.test/index.html");
  const buttons = page.locator(".comb button");
  assert.deepEqual(await pausedTiles(), await buttons.allTextContents());

  // Slow the flight so the pointer lands on the tile well before its destination.
  const point = await buttons.first().evaluate((tile) => {
    const [flight] = tile.getAnimations();
    flight.currentTime = 330;
    flight.playbackRate = .01;
    flight.play();
    const rect = tile.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  assert.deepEqual(await pausedTiles(), await buttons.allTextContents());
  await page.mouse.up();
  await page.waitForSelector("h2:focus");
  assert.equal(await page.locator(".rail [aria-current]").textContent(), "AtomixOS");

  await page.goto("http://site.test/index.html");
  await buttons.first().focus();
  assert.deepEqual(await pausedTiles(), []);
  assert.ok(await buttons.first().evaluate((tile) => tile.getBoundingClientRect().top > 0));

  await page.reload();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !document.querySelector(".panel[inert]"));
  assert.deepEqual(await pausedTiles(), []);
  await page.reload();
  assert.deepEqual(await pausedTiles(), []);
});

test("a sixth project starts a new row on narrow screens", async (t) => {
  const { build, cwd, dist } = fixture(t);
  const path = join(cwd, "projects.json");
  const [project] = JSON.parse(readFileSync(path));
  const projects = Array.from({ length: 6 }, (_, i) => ({ ...project, title: `Project ${i + 1}` }));
  writeFileSync(path, JSON.stringify(projects));
  build(false);
  const page = await openSite(t, dist);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://site.test/index.html");
  const tiles = page.locator("button.hex");
  assert.equal(await tiles.count(), 6);
  assert.ok(await tiles.evaluateAll((buttons) => buttons.every((button) => {
    const box = button.getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth;
  })));
  await tiles.last().click();
  assert.equal(await page.locator("h2:focus").textContent(), "Project 6");
});

test("project navigation and the résumé work without a canvas context", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await page.goto("http://site.test/index.html");
  assert.ok(await page.locator("button.hex").count());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("button.hex").first().click();
  assert.equal(await page.locator("h2:focus").textContent(), "AtomixOS");
  assert.ok(await page.locator(".cta a").first().isVisible());

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("http://site.test/resume.html");
  await page.locator("#avatar").evaluate((image) => image.decode());
  assert.ok(await page.locator("#pdf").isEnabled());
});

for (const empty of [false, true]) {
  const reason = empty ? "the project list is empty" : "navigation fails to load";
  test(`the introduction stands alone if ${reason}`, async (t) => {
    const { build, cwd, dist } = fixture(t);
    if (empty) writeFileSync(join(cwd, "projects.json"), "[]");
    build(false);
    const page = await openSite(t, dist);
    if (!empty) await page.route("**/landing.mjs", (route) => route.abort());
    await page.goto("http://site.test/index.html");
    assert.ok(await page.locator(".intro a[href='resume.html']").isVisible());
    assert.ok(await page.locator(".hint").isHidden());
    assert.ok(await page.locator(".rail").isHidden());
    assert.equal(await page.locator(".snap").count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
  });
}

test("tabbing during smooth scrolling keeps the new focus choice", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/index.html");
  const rail = page.locator(".rail button");
  await rail.nth(2).focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => scrollY > 0);
  await page.keyboard.press("Tab");
  assert.ok(await rail.nth(3).evaluate((button) => button.matches(":focus")));
  await page.waitForFunction(() => scrollY === document.querySelectorAll(".snap")[2].offsetTop);
  assert.equal(await rail.nth(2).getAttribute("aria-current"), "true");
  assert.ok(await rail.nth(3).evaluate((button) => button.matches(":focus")));
});

test("each wheel gesture centers one whole project and leaves it at rest", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.setViewportSize({ width: 865, height: 524 });
  await page.goto("http://site.test/index.html");
  await page.mouse.wheel(0, 40);
  await centered(page, 1);
  // Resizing at rest keeps the project, and a fresh gesture still works afterward.
  await page.setViewportSize({ width: 885, height: 524 });
  assert.equal(await page.evaluate(() => scrollY), 524);
  assert.equal((await page.locator(".panel").nth(1).boundingBox()).x, 0);
  await page.mouse.wheel(0, 40);
  await centered(page, 2);
  await page.mouse.wheel(0, -40);
  await centered(page, 1);

  await page.mouse.wheel(0, 2400);
  // Resizing during a glide keeps its destination.
  await page.waitForFunction(() =>
    document.querySelectorAll(".panel")[1].getBoundingClientRect().left < 0);
  await page.setViewportSize({ width: 865, height: 524 });
  await centered(page, 2);
  await page.mouse.wheel(0, -120);
  await centered(page, 1);

  // Reverse before the first scroll update. Only a fresh push should move us again.
  const stops = await page.evaluate(async () => {
    const wheel = (deltaY) => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
      return scrollY;
    };
    const forward = wheel(120);
    const reverse = wheel(-120);
    await new Promise(requestAnimationFrame);
    // The panel is already centered. A flat or slightly rising trackpad tail
    // above the noise threshold must not take us back to About.
    const momentum = [-80, -8, -6, -5, -6, -5, -5, -2, -3].map(wheel);
    return { forward, reverse, momentum, fresh: wheel(-40) };
  });
  assert.equal(stops.forward, 1048);
  assert.equal(stops.reverse, 524);
  assert.ok(stops.momentum.every((top) => top === 524));
  assert.equal(stops.fresh, 0);
});

test("continuous pixel and line scrolling stop at one project until a new gesture", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);

  for (const mode of ["pixel", "line"]) {
    await page.goto("http://site.test/index.html");
    const timer = await page.evaluate((mode) => {
      const input = mode === "pixel"
        ? { deltaMode: WheelEvent.DOM_DELTA_PIXEL, deltaY: 8 }
        : { deltaMode: WheelEvent.DOM_DELTA_LINE, deltaY: 1 };
      const tick = () => window.dispatchEvent(new WheelEvent("wheel", { ...input, cancelable: true }));
      tick();
      // Start the glide before advancing the clock, independent of native event timing.
      window.dispatchEvent(new Event("scroll"));
      return setInterval(tick, 16);
    }, mode);
    await page.clock.runFor(800);
    await page.evaluate((timer) => clearInterval(timer), timer);
    assert.equal(await page.evaluate(() => scrollY / innerHeight), 1, mode);
    assert.equal((await page.locator(".panel").nth(1).boundingBox()).x, 0, mode);

    // A stronger pixel push works immediately. Line ticks resume after a gap.
    if (mode === "line") await page.clock.runFor(150);
    const next = await page.evaluate((mode) => {
      const deltaMode = mode === "pixel" ? WheelEvent.DOM_DELTA_PIXEL : WheelEvent.DOM_DELTA_LINE;
      window.dispatchEvent(new WheelEvent("wheel", {
        deltaMode, deltaY: mode === "pixel" ? 40 : 1, cancelable: true,
      }));
      return scrollY / innerHeight;
    }, mode);
    assert.equal(next, 2, mode);
  }
});

test("short wheel gestures visit every project in both directions", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/index.html");
  const last = await page.locator(".panel").count() - 1;
  const step = async (direction, index) => {
    await page.mouse.wheel(0, direction * 40);
    await centered(page, index);
  };
  for (let i = 1; i <= last; i++) await step(1, i);
  // Scrolling beyond the last project must not trap the next upward gesture.
  await page.mouse.wheel(0, 40);
  for (let i = last - 1; i >= 0; i--) await step(-1, i);
});

test("direct scrolling transfers focus only from the outgoing panel", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/index.html");
  const step = await page.locator(".snap").nth(1).evaluate((el) => el.offsetTop);

  await page.locator(".intro a").first().focus();
  await page.mouse.wheel(0, step);
  await page.waitForFunction(() => {
    const offset = -document.querySelector(".intro").getBoundingClientRect().left;
    return offset > 0 && offset < innerWidth;
  });
  await page.waitForSelector(".intro[inert]");
  assert.equal(await page.locator(".panel:not([inert]) h2:focus").count(), 1);

  await page.keyboard.press("Tab");
  assert.equal(await page.locator(".cta a:focus").count(), 1);
  await page.mouse.wheel(0, -step);
  await page.waitForSelector(".intro:not([inert])");
  assert.equal(await page.locator("h1:focus").count(), 1);

  const about = page.locator(".rail button").first();
  await about.focus();
  await page.mouse.wheel(0, step);
  await page.waitForSelector(".intro[inert]");
  assert.ok(await about.evaluate((el) => el.matches(":focus")));
});

test("keyboard focus rings stay visible on project and résumé actions", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const checkActions = async (buttons) => {
    const actions = await buttons.all();
    assert.equal(actions.length, 2);
    for (const action of actions) {
      await page.keyboard.press("Tab");
      assert.ok(await action.evaluate((el) => {
        const style = getComputedStyle(el);
        return el.matches(":focus-visible") && parseFloat(style.outlineWidth) >= 2 &&
          style.clipPath === "none";
      }), await action.textContent());
    }
  };

  await page.goto("http://site.test/index.html");
  await page.locator("button.hex").first().focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector("h2:focus");
  await checkActions(page.locator(".cta").first().locator("a"));

  await page.goto("http://site.test/resume.html");
  await page.locator(".contact a").last().focus();
  await checkActions(page.locator(".actions .btn"));
});

test("keyboard navigation stays aligned and short or reduced-motion layouts stack", async (t) => {
  const { build, dist } = fixture(t);
  build(false);
  const page = await openSite(t, dist);
  await page.goto("http://site.test/index.html");
  await page.locator(".hex.me").hover();
  await page.locator(".hex.me").click();
  const tiles = page.locator("button.hex");
  await tiles.last().focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").textContent(), "About");
  await page.keyboard.press("Shift+Tab");
  assert.ok(await tiles.last().evaluate((el) => el.matches(":focus")));
  await tiles.first().focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector("h2:focus");
  assert.equal(await page.locator(".rail [aria-current]").textContent(), "AtomixOS");
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").textContent(), "Project site");
  assert.equal(await page.locator(".sticky").evaluate((el) => el.scrollLeft), 0);
  await page.locator(".rail button").first().click();
  await page.waitForSelector("h1:focus");
  assert.equal((await page.locator(".intro").boundingBox()).x, 0);
  assert.equal(await page.locator(".panel:not([inert])").count(), 1);

  for (const [width, height] of [[844, 390], [320, 640], [390, 844], [865, 524], [768, 1024], [1024, 768], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
    // Inactive panels intentionally move decorative artwork beyond their edges.
    const clipped = await page.locator(".inner > div:first-child, .comb, .num, .cta, .back").evaluateAll(
      (elements) => elements.filter((element) => {
        const box = element.closest(".panel").getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        return rect.top < box.top - 1 || rect.bottom > box.bottom + 1 ||
          rect.left < box.left - 1 || rect.right > box.right + 1;
      }).map((element) => element.closest(".panel").querySelector("h1,h2").textContent),
    );
    assert.deepEqual(clipped, [], `Clipped at ${width}x${height}: ${clipped}`);
    if (width === 844) {
      assert.equal(await page.locator("[inert]").count(), 0);
      assert.ok(await page.locator(".rail").isHidden());
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !document.querySelector(".panel[inert]"));
  await page.locator(".hex.me").click();
  await tiles.nth(1).click();
  assert.equal(await page.locator("h2:focus").textContent(), "Nixstasis");
  await page.locator(".back").nth(1).click();
  assert.ok(await page.locator("h1").evaluate((el) => el.matches(":focus")));
});
