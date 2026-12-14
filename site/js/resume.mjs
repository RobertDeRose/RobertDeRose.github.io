/** @import {Contact} from "./stamp-contact.mjs" */

const download = document.getElementById("pdf");

/** @return {!Contact} Contact details shared by the reveal and download actions. */
function readContact() {
  const decode = (value) => value ? [...atob(value)].reverse().join("") : "";
  return { email: decode(download.dataset.e), phone: decode(download.dataset.p) };
}

document.querySelector(".reveal")?.addEventListener("click", (event) => {
  const { email } = readContact();
  const link = document.createElement("a");
  link.href = "mailto:" + email;
  link.textContent = email;
  link.className = "web-only";
  event.currentTarget.replaceWith(link);
  link.focus();
});

/**
 * @param {string} src
 * @return {!Promise<void>}
 */
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = reject;
    document.head.append(script);
  });
}

/**
 * @param {string} url
 * @return {!Promise<!Response>}
 */
async function get(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load ${url} (${response.status})`);
  return response;
}

download.addEventListener("click", async () => {
  download.disabled = true;
  try {
    const layout = await get("resume-pdf.json").then((r) => r.json());
    const [pdf, font, { stampContact }] = await Promise.all([
      get("resume.pdf").then((r) => r.arrayBuffer()),
      get(layout.font).then((r) => r.arrayBuffer()),
      import("./stamp-contact.mjs"),
      window.PDFLib || loadScript("js/vendor/pdf-lib.min.js"),
      window.fontkit || loadScript("js/vendor/fontkit.umd.min.js"),
    ]);
    const lib = { ...window.PDFLib, fontkit: window.fontkit };
    const bytes = await stampContact(lib, pdf, font, layout, readContact());
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    link.download = download.dataset.name.replace(/\s+/g, "-") + "-Resume.pdf";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch (error) {
    console.error(error);
    window.print();
  } finally {
    download.disabled = false;
  }
});
