/* Burning annotations into the page.

   This is what makes a redaction real. A redaction box drawn in the editor sits
   *over* the page — the words underneath are still in the content stream, and
   anyone can select them in another reader. Flattening replaces the page with a
   picture of itself: the box is now opaque pixels and there is nothing left
   underneath to find.

   The cost is honest and stated in the UI: the flattened page has no live text,
   no vectors and no selectable content. */
import { PDFDocument } from "pdf-lib";
import { rasterizePage } from "./raster.js";
import { canvasToBlob, yieldToUi } from "./util.js";

export const REDACTION_DPI = [
  { value: "150", label: "150 DPI", hint: "Smaller file" },
  { value: "200", label: "200 DPI", hint: "Recommended" },
  { value: "300", label: "300 DPI", hint: "Print quality" },
];

/** Which working pages carry a redaction box. */
export function pagesWithRedactions(session, pages) {
  return (pages || session.state.pages).filter(function (wp) {
    return session.annotsFor(wp.id).some(function (a) {
      return a.type === "redact";
    });
  });
}

/**
 * Render each given page to a one-page PDF with everything baked in.
 * @returns {Promise<Array<{pageId: string, bytes: Uint8Array, name: string}>>}
 */
export async function buildFlattenedPages(session, pages, options) {
  const opts = options || {};
  const dpi = opts.dpi || 200;
  const quality = opts.quality === undefined ? 0.92 : opts.quality;
  const out = [];

  for (let i = 0; i < pages.length; i += 1) {
    const wp = pages[i];
    /* eslint-disable no-await-in-loop */
    const raster = await rasterizePage(session, wp, { dpi: dpi });
    const blob = await canvasToBlob(raster.canvas, "image/jpeg", quality);

    const doc = await PDFDocument.create();
    doc.setProducer("Folio");
    const image = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const page = doc.addPage([raster.width, raster.height]);
    page.drawImage(image, { x: 0, y: 0, width: raster.width, height: raster.height });

    out.push({
      pageId: wp.id,
      bytes: await doc.save({ useObjectStreams: true }),
      name: "flattened page",
    });

    if (opts.onProgress) opts.onProgress((i + 1) / pages.length);
    await yieldToUi();
  }

  return out;
}
