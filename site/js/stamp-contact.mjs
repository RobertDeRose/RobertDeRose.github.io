/** @typedef {{email: string, phone: string}} Contact */

/**
 * Coordinates and sizes are in PDF points. Each (x, y) marks the left end of
 * a first-page baseline measured from the lower left. RGB channels range from 0 to 1.
 * @typedef {{key: string, x: number, y: number, width: number, size: number,
 *     color: !Array<number>}} ContactSlot
 */

/** @typedef {{font: string, slots: !Array<!ContactSlot>}} ContactLayout */

/**
 * @typedef {{PDFDocument: !Function, PDFString: !Function, rgb: !Function,
 *     setCharacterSpacing: !Function, fontkit: !Object}} PdfLibraries
 */

/**
 * Adds text and links in each reserved slot that has a contact value.
 * @param {!PdfLibraries} lib pdf-lib exports and fontkit from Node or browser globals.
 * @param {(!Uint8Array|!ArrayBuffer)} pdfBytes Unstamped PDF.
 * @param {(!Uint8Array|!ArrayBuffer)} fontBytes Shared font for every slot.
 * @param {!ContactLayout} layout
 * @param {!Contact} contact
 * @return {!Promise<!Uint8Array>} Completed PDF bytes.
 */
export async function stampContact(lib, pdfBytes, fontBytes, layout, contact) {
  const { PDFDocument, PDFString, rgb, setCharacterSpacing, fontkit } = lib;
  // Keep the document properties the build set (title, author) instead of pdf-lib's defaults.
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: true });
  const page = doc.getPage(0);
  const href = { email: (v) => `mailto:${v}`, phone: (v) => `tel:${v.replace(/[^\d+]/g, "")}` };

  for (const slot of layout.slots) {
    const text = contact[slot.key];
    if (!text) continue;
    // Chrome kerns the text it lays out and pdf-lib does not, so spread the
    // difference across the characters to fill exactly the space Chrome reserved.
    const natural = font.widthOfTextAtSize(text, slot.size);
    const width = slot.width || natural;
    page.pushOperators(setCharacterSpacing((width - natural) / text.length));
    page.drawText(text, { x: slot.x, y: slot.y, size: slot.size, font, color: rgb(...slot.color) });
    page.pushOperators(setCharacterSpacing(0));
    if (!href[slot.key]) continue;
    // A clickable link over the text, like the other contact links Chrome writes.
    const link = doc.context.register(
      doc.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [slot.x, slot.y - slot.size * 0.25, slot.x + width, slot.y + slot.size * 0.9],
        Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: PDFString.of(href[slot.key](text)) },
      }),
    );
    page.node.addAnnot(link);
  }
  return doc.save();
}
