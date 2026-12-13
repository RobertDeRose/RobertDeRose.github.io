// Letter geometry in PDF points. Chrome measures CSS pixels at 96 per inch.
const mm = 72 / 25.4;
export const pointPerPixel = 72 / 96;
export const paper = { width: 612, height: 792, top: 9 * mm, left: 12 * mm };
export const printWidth = (paper.width - 2 * paper.left) / pointPerPixel;
export const printHeight = (paper.height - 2 * paper.top) / pointPerPixel;

const scale = 0.72;
// Measure the unscaled body so narrow paper can shrink the page without feedback.
const steps = Array.from({ length: 30 }, (_, i) => {
  const width = Math.floor(printWidth) - i * 8;
  const zoom = (scale * (width - 8) / printWidth).toFixed(3);
  return `@container (max-width: ${width - 0.5}px) { .page { zoom: ${zoom}; } }`;
});

export const printRules = `
@page { size: ${paper.width}pt ${paper.height}pt; margin: ${paper.top}pt ${paper.left}pt; }
@media print {
  body { container-type: inline-size; }
  .page { zoom: ${scale}; }
  /* Match the fractional paper width even in the rounded measurement viewport. */
  .contact { max-width: ${printWidth / scale}px; }
  ${steps.join("\n")}
}`;
