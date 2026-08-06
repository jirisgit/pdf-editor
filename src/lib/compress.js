/* Compression.

   Two honest options, and the UI says which is which:

   · rebuild — copy every page into a fresh document written with cross-reference
     and object streams. Nothing is re-encoded, so nothing is lost; the saving is
     whatever slack the original writer left behind.
   · rasterise — render each page to an image at a chosen resolution and rebuild
     the file around those images. This is the option that actually shrinks scans
     and image-heavy brochures, and it is lossy: vectors and live text become
     pixels. The text can be kept as an invisible layer so search and copy still
     work, and anything drawn over the page (including redaction boxes) is burnt
     in for good. */
import {
  PDFDocument,
  StandardFonts,
  pushGraphicsState,
  popGraphicsState,
  beginText,
  endText,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
} from "pdf-lib";
import { compose } from "./matrix.js";
import { scanPlacements, objectFor } from "./extract-images.js";
import { rasterizePage } from "./raster.js";
import { assemble, applyMetadata, encodable } from "./export.js";
import { canvasToBlob, yieldToUi } from "./util.js";

export const PRESETS = [
  { value: "rebuild", label: "Rebuild", hint: "Lossless", dpi: 0, quality: 0, description: "Rewrite the file with object streams. Nothing is re-encoded." },
  { value: "balanced", label: "Balanced", hint: "150 DPI", dpi: 150, quality: 0.75, description: "Readable on screen and fine for most printing." },
  { value: "small", label: "Small", hint: "110 DPI", dpi: 110, quality: 0.6, description: "Email-sized. Fine detail starts to soften." },
  { value: "tiny", label: "Tiny", hint: "72 DPI", dpi: 72, quality: 0.45, description: "Screen only. Small type will be hard to read." },
  { value: "custom", label: "Custom", hint: "", dpi: 150, quality: 0.75, description: "Pick the resolution and quality yourself." },
];

export function presetByValue(value) {
  return (
    PRESETS.find(function (p) {
      return p.value === value;
    }) || PRESETS[0]
  );
}

/** What is actually inside this document — the numbers that make the preset
 *  choice an informed one rather than a guess. */
export async function analyze(session, pages, onProgress) {
  let imageCount = 0;
  let imagePixels = 0;
  let maxDpi = 0;
  let charCount = 0;
  let vectorOps = 0;
  const seen = new Set();

  for (let i = 0; i < pages.length; i += 1) {
    const wp = pages[i];
    if (!wp.blank) {
      const pdfPage = await session.getPdfPage(wp.srcId, wp.index);
      const placements = await scanPlacements(pdfPage);

      for (const place of placements) {
        if (!place.objId) continue;
        const key = wp.srcId + ":" + wp.index + ":" + place.objId;
        if (seen.has(key)) continue;
        seen.add(key);
        const data = await objectFor(pdfPage, place.objId);
        if (!data || !data.width) continue;
        imageCount += 1;
        imagePixels += data.width * data.height;
        const placedWidth = Math.hypot(place.ctm[0], place.ctm[1]);
        if (placedWidth > 1) maxDpi = Math.max(maxDpi, Math.round(data.width / (placedWidth / 72)));
      }

      const content = await pdfPage.getTextContent();
      for (const item of content.items) charCount += item.str ? item.str.length : 0;

      const opList = await pdfPage.getOperatorList();
      vectorOps += opList.fnArray.length;
    }
    if (onProgress) onProgress((i + 1) / pages.length);
    await yieldToUi();
  }

  return {
    pageCount: pages.length,
    imageCount: imageCount,
    imagePixels: imagePixels,
    maxDpi: maxDpi,
    charCount: charCount,
    vectorOps: vectorOps,
  };
}

/**
 * @returns {Promise<{bytes: Uint8Array, mode: string, droppedChars: number}>}
 */
export async function compress(session, options) {
  const opts = options || {};
  const pages = opts.pages || session.state.pages;

  if (opts.mode === "rebuild") {
    const result = await assemble(session, { pages: pages, onProgress: opts.onProgress, metadata: opts.metadata });
    return { bytes: result.bytes, mode: "rebuild", droppedChars: result.droppedChars };
  }

  const dpi = Math.max(36, Math.min(400, opts.dpi || 150));
  const quality = Math.max(0.2, Math.min(0.95, opts.quality || 0.75));
  const out = await PDFDocument.create();
  let font = null;
  let droppedChars = 0;

  for (let i = 0; i < pages.length; i += 1) {
    const wp = pages[i];
    const raster = await rasterizePage(session, wp, { dpi: dpi, grayscale: opts.grayscale });

    const blob = await canvasToBlob(raster.canvas, "image/jpeg", quality);
    const jpeg = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));

    const page = out.addPage([raster.width, raster.height]);
    page.drawImage(jpeg, { x: 0, y: 0, width: raster.width, height: raster.height });

    if (opts.keepText && raster.pdfPage) {
      if (!font) font = await out.embedFont(StandardFonts.Helvetica);
      droppedChars += await drawInvisibleText(page, raster.pdfPage, raster.viewport, font);
    }

    if (opts.onProgress) opts.onProgress((i + 1) / pages.length);
    await yieldToUi();
  }

  applyMetadata(out, opts.metadata);
  const bytes = await out.save({ useObjectStreams: true });
  return { bytes: bytes, mode: "raster", droppedChars: droppedChars };
}

/** Re-lay the page's text on top of the image with rendering mode 3 (invisible),
 *  squeezed horizontally so each run covers the same width it did originally —
 *  selection rectangles then land where the reader expects them. */
async function drawInvisibleText(page, pdfPage, viewport1, font) {
  const content = await pdfPage.getTextContent();
  if (!content.items.length) return 0;

  const flip = [1, 0, 0, -1, 0, viewport1.height];
  const base = compose(viewport1.transform, flip);

  page.setFont(font);
  const pair = page.getFont();
  const fontKey = pair[1];

  const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible), setFontAndSize(fontKey, 1)];
  let dropped = 0;

  for (const item of content.items) {
    if (!item.str || !item.str.trim()) continue;
    const safe = encodable(font, item.str);
    dropped += safe.dropped;

    const m = compose(item.transform, base);
    const unit = font.widthOfTextAtSize(safe.text, 1) * Math.hypot(m[0], m[1]);
    const squeeze = unit > 0.0001 && item.width > 0 ? item.width / unit : 1;

    ops.push(setTextMatrix(m[0] * squeeze, m[1] * squeeze, m[2], m[3], m[4], m[5]));
    ops.push(showText(font.encodeText(safe.text)));
  }

  ops.push(endText(), popGraphicsState());
  page.pushOperators.apply(page, ops);
  return dropped;
}
