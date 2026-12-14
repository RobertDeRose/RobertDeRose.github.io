import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFString, rgb, setCharacterSpacing } from "pdf-lib";
import { chromium } from "playwright-core";
import { paper, pointPerPixel, printHeight, printWidth } from "../resume-theme/print.js";
import { stampContact } from "../site/js/stamp-contact.mjs";

/** @import {Contact, ContactLayout} from "../site/js/stamp-contact.mjs" */

/**
 * Measures the hidden contact text in Chrome before printing.
 * @param {{width: number, height: number}} area Printable Letter area in CSS pixels.
 * @return {!Promise<!Array<!Object>>} Baselines in CSS pixels from the top left.
 * @throws {Error} If a font is missing or a contact falls outside the printable area.
 */
async function measureContacts(area) {
  document.documentElement.classList.add("pdf-build");
  await document.fonts.ready;
  // A successful navigation can still leave the heading in a fallback font.
  for (const family of ["Anton", "Red Hat Display", "Red Hat Mono"]) {
    const faces = [...document.fonts].filter((font) => font.family.replaceAll('"', "") === family);
    if (!faces.some((font) => font.status === "loaded") || faces.some((font) => font.status === "error")) {
      throw new Error(`Failed to load print font: ${family}`);
    }
  }
  const marks = [];
  for (const el of document.querySelectorAll(".contact > *")) {
    if (!el.getClientRects().length) continue;
    // A single overflowing link can shrink the entire printout after measurement.
    const bounds = el.getBoundingClientRect();
    const field = el.dataset.c || "profile link";
    if (bounds.left < 0 || bounds.right > area.width || el.scrollWidth > el.clientWidth) {
      throw new Error(`The ${field} exceeds the printable width. Use a shorter value.`);
    }
    if (bounds.top < 0 || bounds.bottom > area.height) {
      throw new Error(`The ${field} must fit on the first page.`);
    }
    if (!el.dataset.c) continue;

    // An empty inline block's bottom edge sits on the surrounding text baseline.
    const start = document.createElement("i");
    start.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
    const end = start.cloneNode();
    el.prepend(start);
    el.append(end);
    const box = start.getBoundingClientRect();
    const right = end.getBoundingClientRect().left;
    const style = getComputedStyle(el);
    marks.push({
      key: el.dataset.c,
      x: box.left,
      y: box.top,
      width: right - box.left,
      size: parseFloat(style.fontSize) * el.currentCSSZoom,
      color: style.color.match(/[\d.]+/g).slice(0, 3).map((c) => Number(c) / 255),
    });
  }
  return marks;
}

/**
 * Prints the public PDF and reserves its first-page contact slots.
 * @param {{name: string, label: string, url: string}} basics PDF metadata.
 * @return {!Promise<{pdf: !Uint8Array, layout: !ContactLayout}>}
 */
export async function printResume(basics) {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    // Round up to the full Letter content width and keep scrollbars out of the measurement.
    const page = await browser.newPage({ viewport: { width: Math.ceil(printWidth), height: 2000 } });
    await page.emulateMedia({ media: "print" });
    await page.goto(pathToFileURL(resolve("dist/resume.html")).href);
    const marks = await page.evaluate(measureContacts, { width: printWidth, height: printHeight });
    const printed = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const doc = await PDFDocument.load(printed);
    if (doc.getPageCount() > 2) {
      throw new Error(`Resume has ${doc.getPageCount()} pages. Trim the print content to fit two.`);
    }
    doc.setTitle(`${basics.name} · Resume`, { showInWindowTitleBar: true });
    doc.setAuthor(basics.name);
    if (basics.label) doc.setSubject(basics.label);
    doc.setCreator(basics.url || basics.name);
    doc.setProducer("Chrome and pdf-lib");

    const layout = {
      font: "fonts/RedHatMono-Regular-ascii.ttf",
      slots: marks.map((m) => ({
        key: m.key,
        x: paper.left + m.x * pointPerPixel,
        y: paper.height - paper.top - m.y * pointPerPixel,
        width: m.width * pointPerPixel,
        size: m.size * pointPerPixel,
        color: m.color,
      })),
    };
    return { pdf: await doc.save(), layout };
  } finally {
    await browser.close();
  }
}

/**
 * Uses the same font and stamping code as the browser download.
 * @param {!Uint8Array} pdf
 * @param {!ContactLayout} layout
 * @param {!Contact} contact
 * @return {!Promise<!Uint8Array>}
 */
export function stampLocal(pdf, layout, contact) {
  const lib = { PDFDocument, PDFString, rgb, setCharacterSpacing, fontkit };
  return stampContact(lib, pdf, readFileSync(`dist/${layout.font}`), layout, contact);
}
