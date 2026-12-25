import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { build } from "esbuild";
import { render } from "jsonresume-theme-hexways";
import { printResume, stampLocal } from "./resume-pdf.mjs";

/** @import {Contact} from "../site/js/stamp-contact.mjs" */

/** @return {!Contact} Nonempty overrides win independently. */
function readContact() {
  const path = "private/contact.json";
  const local = !process.env.CI && existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).basics : {};
  return {
    email: process.env.RESUME_EMAIL?.trim() || local?.email?.trim() || "",
    phone: process.env.RESUME_PHONE?.trim() || local?.phone?.trim() || "",
  };
}

const privatePdf = process.argv.includes("--private");
if (privatePdf && process.env.CI) throw new Error("Private PDFs are only available outside CI.");
const contact = readContact();
if (privatePdf && (!contact.email || !contact.phone)) {
  throw new Error("A private PDF requires both email and phone in private/contact.json or RESUME_EMAIL and RESUME_PHONE.");
}

const resume = JSON.parse(readFileSync("resume.json", "utf8"));
const projects = JSON.parse(readFileSync("projects.json", "utf8")).map(({ project, title, ...panel }) => {
  const entry = resume.projects.find((p) => p.name === project);
  if (!entry?.url || !entry.color) throw new Error(`Missing resume project URL or color for ${project}`);
  return { ...panel, name: title || project, site: entry.url, color: entry.color };
});

rmSync("dist", { recursive: true, force: true });
cpSync("site", "dist", { recursive: true });
mkdirSync("dist/js/vendor", { recursive: true });
cpSync("node_modules/pdf-lib/dist/pdf-lib.min.js", "dist/js/vendor/pdf-lib.min.js");
cpSync("node_modules/@pdf-lib/fontkit/dist/fontkit.umd.min.js", "dist/js/vendor/fontkit.umd.min.js");
writeFileSync("dist/js/projects.mjs", `export default ${JSON.stringify(projects)};\n`);
writeFileSync("dist/resume.html", render(resume, contact));

const { pdf, layout } = await printResume(resume.basics);
for (const [key, value] of Object.entries(contact)) {
  if (value && !layout.slots.some((slot) => slot.key === key && slot.width > 0)) {
    throw new Error(`Missing PDF slot for ${key}`);
  }
}
writeFileSync("dist/resume.pdf", pdf);
writeFileSync("dist/resume-pdf.json", JSON.stringify(layout));
console.log(`dist/resume.pdf: ${layout.slots.length} contact slot(s) reserved`);

// The hidden game extrudes the letters of the heading, so it needs their outlines, centered and two units tall.
const heading = readFileSync("site/index.html", "utf8").match(/<h1.*?>(.*?)<\/h1>/s)[1].replace(/<.*?>|\s/gs, "");
const font = fontkit.create(readFileSync("site/fonts/Anton-Regular.woff2")), half = font.capHeight / 2;
const outlines = Object.fromEntries([...new Set(heading.toUpperCase())].map((letter) => {
  const { path } = font.glyphForCodePoint(letter.codePointAt(0));
  const middle = (path.bbox.minX + path.bbox.maxX) / 2;
  return [letter, path.commands.map(({ command, args }) =>
    [command, ...args.map((v, i) => Number(((v - (i % 2 ? half : middle)) / half).toFixed(4)))])];
}));
writeFileSync("dist/js/glyphs.mjs", `export default ${JSON.stringify(outlines)};
export const capHeight = ${font.capHeight / font.unitsPerEm};\n`);
const game = "dist/js/asteroids.mjs";
const { metafile } = await build({
  entryPoints: [game], outfile: game, allowOverwrite: true, metafile: true,
  // The page has already loaded the projects.
  external: ["./projects.mjs"],
  bundle: true, minify: true, format: "esm", target: "es2022", logLevel: "warning",
});
for (const inlined of Object.keys(metafile.inputs)) {
  if (inlined.startsWith("dist/") && inlined !== game) rmSync(inlined);
}

if (privatePdf) {
  const finished = await stampLocal(pdf, layout, contact);
  const path = "private/Robert-DeRose-Resume.pdf";
  mkdirSync("private", { recursive: true });
  writeFileSync(path, finished);
  console.log(path);
}
