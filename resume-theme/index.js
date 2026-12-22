import { printRules } from "./print.js";

/** @import {Contact} from "../site/js/stamp-contact.mjs" */

/**
 * JSON Resume data with grouped work highlights and a screen-only footer.
 * @typedef {{basics: !Object, work: !Array<!Object>, projects: !Array<!Object>,
 *     skills: !Array<!Object>, education: !Array<!Object>, openSource: !Object}} Resume
 */

const PALETTE = ["#6f9cff", "#b98cff", "#6fdc8c", "#ff9a5c", "#ff6f96", "#5fd4e0"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function /** string */ esc(/** string= */ s = "") {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function /** string */ paras(/** string= */ s = "") {
  return s.split(/\n{2,}/).map((p) => `<p>${esc(p)}</p>`).join("");
}

function /** string */ host(/** string= */ u = "") {
  return u.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

// Split and escape the text to discourage simple address scrapers while supporting
// browser printing with JavaScript disabled.
function /** string */ cssEscape(/** string */ t) {
  return [...t].map((c) => "\\" + c.codePointAt(0).toString(16) + " ").join("");
}

/**
 * Reserves a contact slot for printing and appends its generated CSS to rules.
 * @param {string} value
 * @param {!Array<string>} rules
 * @param {string} key
 * @return {string} Print-only markup.
 */
function printOnly(value, rules, key) {
  const spans = [];
  for (let i = 0; i < value.length; i += 3) {
    const k = `k${rules.length}`;
    rules.push(`.${k}::before{content:"${cssEscape(value.slice(i, i + 3))}"}`);
    spans.push(`<span class="${k}"></span>`);
  }
  return `<span class="pc" data-c="${key}">${spans.join("")}</span>`;
}

// Reversible in the browser. The public HTML contains both contact values.
function /** string */ hide(/** string */ v) {
  return Buffer.from([...v].reverse().join("")).toString("base64");
}

/**
 * Formats an ISO date as a year or month and year, omitting the day.
 * @param {string|undefined} s
 * @return {string}
 */
function date(s) {
  if (!s) return "";
  const [y, m] = s.split("-");
  return m ? `${MONTHS[+m - 1]} ${y}` : y;
}

function /** string */ initials(/** string= */ n = "") {
  return n.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
}

/**
 * @param {string} start
 * @param {string|undefined} end
 * @return {string}
 */
function range(start, end) {
  const first = date(start);
  const last = end ? date(end) : "Present";
  return first === last ? first : `${first} – ${last}`;
}

function /** string */ list(/** !Array<string> */ items) {
  return `<ul>${items.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>`;
}

/**
 * Divides one ordered list at the zero-based start of each group.
 * @param {{highlights: !Array<string>,
 *     highlightGroups: (!Array<{title: string, start: number}>|undefined)}} job
 * @return {string}
 */
function bullets(job) {
  const { highlights = [], highlightGroups = [] } = job;
  if (!highlightGroups.length) return highlights.length ? list(highlights) : "";
  return highlightGroups.map(({ title, start }, index) => {
    const end = highlightGroups[index + 1]?.start ?? highlights.length;
    if (!Number.isInteger(start) || (index === 0 && start !== 0) || start >= end || end > highlights.length) {
      throw new Error(`Invalid highlight group start for "${title}"`);
    }
    return `<h4 class="era">${esc(title)}</h4>${list(highlights.slice(start, end))}`;
  }).join("");
}

function /** string */ tags(/** !Array<string>= */ items = []) {
  return items.length ? `<div class="tags">${items.map((k) => `<span>${esc(k)}</span>`).join("")}</div>` : "";
}

function /** string */ section(/** string */ id, /** string */ title, /** string */ body) {
  return body ? `<section class="${id}"><h2>${title}</h2>${body}</section>` : "";
}

/**
 * @param {!Object} b
 * @param {!Contact} details
 * @param {!Array<string>} rules
 * @return {string}
 */
function header(b, details, rules) {
  const contact = [
    details.email && '<button class="reveal" type="button">Show email</button>',
    details.email && printOnly(details.email, rules, "email"),
    details.phone && printOnly(details.phone, rules, "phone"),
    b.url && `<a class="site" href="${esc(b.url)}">${esc(host(b.url))}</a>`,
    // Print shows the address itself, since a bare "GitHub" means nothing on paper.
    ...(b.profiles || []).map((p) => `<a href="${esc(p.url)}"><span class="web-only">${esc(p.network)}</span><span class="print-only">${esc(host(p.url).replace(/^www\./, ""))}</span></a>`),
  ].filter(Boolean);
  return `
  <header class="top">
    <div class="photo"><span>${b.image ? `<img id="avatar" src="${esc(b.image)}" alt=""><img class="real" src="${esc(b.image)}" alt="${esc(b.name)}"><canvas id="hexface" aria-hidden="true"></canvas>` : `<b>${esc(initials(b.name))}</b>`}</span></div>
    <div class="id">
      <p class="label">${esc(b.label)}</p>
      <h1>${esc(b.name).replace(/ (\p{L}) /u, ' <span class="initial">$1</span> ')}</h1>
      <nav class="contact">${contact.join("")}</nav>
    </div>
    <div class="actions">
      <button class="btn" type="button" id="pdf" data-name="${esc(b.name)}"${details.email ? ` data-e="${hide(details.email)}"` : ""}${details.phone ? ` data-p="${hide(details.phone)}"` : ""}>Download PDF</button>
      ${b.url ? `<a class="btn secondary" href="${esc(b.url)}">Projects</a>` : ""}
    </div>
  </header>
  ${b.summary ? `<div class="summary">${paras(b.summary)}</div>` : ""}`;
}

/**
 * @param {!Array<!Object>=} items
 * @return {string}
 */
const work = (items = []) =>
  items
    .map(
      (w) => `
    <article class="job">
      <div class="when">${range(w.startDate, w.endDate)}</div>
      <h3>${esc(w.position)} <span>${w.url ? `<a href="${esc(w.url)}">${esc(w.name)}</a>` : esc(w.name)}</span></h3>
      ${w.location ? `<div class="where">${esc(w.location)}</div>` : ""}
      ${w.summary ? `<p>${esc(w.summary)}</p>` : ""}
      ${bullets(w)}
    </article>`,
    )
    .join("");

// Printed contact icons use the accent color in place of the C placeholder.
const ICON = {
  email: "<rect x='1.5' y='3.5' width='13' height='9' rx='1.5' fill='none' stroke='C' stroke-width='1.4'/><path d='M2 4.5l6 4.5 6-4.5' fill='none' stroke='C' stroke-width='1.4'/>",
  phone: "<path d='M5 1.8h2.2l1 3-1.6 1.2a8 8 0 0 0 3.4 3.4l1.2-1.6 3 1v2.2c0 .9-.7 1.6-1.6 1.6A11.4 11.4 0 0 1 3.4 3.4C3.4 2.5 4.1 1.8 5 1.8z' fill='none' stroke='C' stroke-width='1.3' stroke-linejoin='round'/>",
  site: "<circle cx='8' cy='8' r='6.3' fill='none' stroke='C' stroke-width='1.3'/><path d='M1.8 8h12.4M8 1.7c2 2 2 10.6 0 12.6M8 1.7c-2 2-2 10.6 0 12.6' fill='none' stroke='C' stroke-width='1.1'/>",
  linkedin: "<rect x='1' y='1' width='14' height='14' rx='2.5' fill='C'/><path d='M4.4 6.8v4.8M4.4 4.3v.1M7.3 11.6V6.8M7.3 8.9c0-1.3.9-2.1 2-2.1s1.8.8 1.8 2.1v2.7' stroke='#fff' stroke-width='1.5' stroke-linecap='round' fill='none'/>",
  github: "<path fill='C' d='M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z'/>",
};
function /** string */ iconUrl(/** string */ name) {
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'>${ICON[name].replaceAll("'C'", "'#3b5fd6'")}</svg>`)}")`;
}

const CONTACT_ICONS = [
  [".contact .pc[data-c=email]", "email"], [".contact .pc[data-c=phone]", "phone"], [".contact a.site", "site"],
  [".contact a[href*='linkedin.com']", "linkedin"], [".contact a[href*='://github.com']", "github"],
].map(([sel, name]) => `${sel}::before { background-image: ${iconUrl(name)}; }`).join("\n");

/**
 * Renders shared projects and any entries specific to screen or print.
 * @param {!Array<!Object>=} items
 * @return {string}
 */
const projects = (items = []) =>
  items.length
    ? `<ul class="picks">${items
        .map(
          (p, i) => `
      <li class="${p.printOnly ? "print-only" : p.webOnly ? "web-only" : ""}" style="--pc:${esc(p.color || PALETTE[i % PALETTE.length])}">
        <h3>${p.url ? `<a href="${esc(p.url)}">${esc(p.name)}</a>` : esc(p.name)}</h3>
        ${p.description ? `<p>${esc(p.description)}</p>` : ""}
      </li>`,
        )
        .join("")}</ul>`
    : "";

/**
 * Renders the screen-only footer of tools and upstream contributions.
 * @param {!Object|undefined} o
 * @return {string}
 */
const openSource = (o) =>
  o
    ? `<section class="oss web-only"><h2>${esc(o.title)}</h2>
    ${o.summary ? `<p class="lede">${esc(o.summary)}</p>` : ""}
    <div class="oss-grid">
      <div><h3>Notable contributions</h3><ul class="toolset">${(o.contributions || []).map((c) => `<li><a href="${esc(c.url)}">${esc(c.repo)}</a> <span>${esc(c.text)}</span></li>`).join("")}</ul>
      ${o.all ? `<p class="more"><a href="${esc(o.all)}">All my merged upstream pull requests →</a></p>` : ""}</div>
      <div><h3>Daily drivers</h3><ul class="toolset">${(o.tools || []).map((t) => `<li><a href="${esc(t.url)}">${esc(t.name)}</a> <span>${esc(t.note)}</span></li>`).join("")}</ul></div>
    </div></section>`
    : "";

/**
 * @param {!Array<!Object>=} items
 * @return {string}
 */
const skills = (items = []) =>
  items.length ? `<div class="skill-list">${items.map((s) => `<div class="skill"><h3>${esc(s.name)}</h3>${tags(s.keywords)}</div>`).join("")}</div>` : "";

/**
 * @param {!Array<!Object>=} items
 * @return {string}
 */
const education = (items = []) =>
  items
    .map(
      (e) => `
    <div class="edu">
      <h3>${esc(e.institution)}</h3>
      <p>${esc([e.studyType, e.area].filter(Boolean).join(", "))}</p>
      <div class="when">${range(e.startDate, e.endDate)}${e.score ? ` · ${esc(e.score)}` : ""}</div>
    </div>`,
    )
    .join("");

/**
 * Renders one document for the screen and print stylesheets.
 * @param {!Resume} resume
 * @param {!Contact=} contact
 * @return {string} Complete HTML with references to the site assets.
 */
export function render(resume, contact = { email: "", phone: "" }) {
  const b = resume.basics || {};
  const rules = [];
  const top = header(b, contact, rules);
  const main = section("experience", "Experience", work(resume.work));
  const side = [
    section("projects", "Projects", projects(resume.projects)),
    section("skills", "Skills", skills(resume.skills)),
    section("education", "Education", education(resume.education)),
  ].join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(b.name)} · Resume</title>
<meta name="description" content="${esc(b.name)}, ${esc(b.label)}.">
<meta name="theme-color" content="#070a10">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="stylesheet" href="css/fonts.css">
<link rel="stylesheet" href="css/buttons.css">
<link rel="stylesheet" href="css/resume.css">
<style>${printRules}${CONTACT_ICONS}${rules.join("")}</style>
</head>
<body>
<canvas id="lattice" aria-hidden="true"></canvas>
<div class="page">
  ${top}
  <div class="cols">
    <main>${main}</main>
    <aside>${side}</aside>
  </div>
  ${openSource(resume.openSource)}
</div>
<script src="js/resume-effects.js"></script>
<script type="module" src="js/resume.mjs"></script>
</body>
</html>`;
}
