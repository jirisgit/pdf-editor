/* Turning a working page into pixels — with everything drawn on it baked in.

   Shared by the rasterising compressor and by "apply redactions", which is the
   only operation in the app that genuinely removes content from a file rather
   than covering it up. */
import { viewportFor } from "./geometry.js";
import { renderToCanvas, toGrayscale } from "./render.js";
import { paintAnnots, whenImageReady, imageCacheMap } from "./annots.js";

/* Canvas limits vary by browser; 40 megapixels is comfortably inside all of them. */
export const MAX_PIXELS = 40e6;

/**
 * Render one working page, annotations included.
 * @returns {Promise<{canvas: HTMLCanvasElement, width: number, height: number,
 *                    pdfPage: object|null, viewport: object|null}>}
 *          width/height are the page size in points.
 */
export async function rasterizePage(session, wp, options) {
  const opts = options || {};
  const dpi = Math.max(36, Math.min(600, opts.dpi || 150));

  let width;
  let height;
  let canvas;
  let pdfPage = null;
  let viewport = null;

  if (wp.blank) {
    width = wp.width;
    height = wp.height;
    canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((width * dpi) / 72));
    canvas.height = Math.max(1, Math.round((height * dpi) / 72));
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    const meta = session.metaFor(wp);
    pdfPage = await session.getPdfPage(wp.srcId, wp.index);
    viewport = viewportFor(pdfPage, meta, wp.rotate, 1);
    width = viewport.width;
    height = viewport.height;
    const rendered = await renderToCanvas(pdfPage, meta, wp.rotate, dpi / 72, MAX_PIXELS);
    canvas = rendered.canvas;
  }

  const annots = session.annotsFor(wp.id);
  if (annots.length) {
    for (const a of annots) if (a.type === "image") await whenImageReady(a);
    const ctx = canvas.getContext("2d");
    const scale = canvas.width / width;
    /* highlights multiply into the page, everything else paints over it */
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    paintAnnots(
      ctx,
      annots.filter(function (a) {
        return a.type === "highlight";
      }),
      scale,
      imageCacheMap()
    );
    ctx.restore();
    paintAnnots(
      ctx,
      annots.filter(function (a) {
        return a.type !== "highlight";
      }),
      scale,
      imageCacheMap()
    );
  }

  return {
    canvas: opts.grayscale ? toGrayscale(canvas) : canvas,
    width: width,
    height: height,
    pdfPage: pdfPage,
    viewport: viewport,
  };
}
