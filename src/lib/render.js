/* Canvas rendering helpers shared by the viewer, the page organiser and the
   rasterising compressor. */
import { viewportFor } from "./geometry.js";

export function pixelRatio(cap) {
  const dpr = window.devicePixelRatio || 1;
  return Math.min(cap || 2, Math.max(1, dpr));
}

/** Render a page into an existing canvas. Returns the render task so callers can
 *  cancel it when the user scrolls away or changes zoom mid-flight. */
export function renderInto(canvas, pdfPage, viewport, ratio) {
  const r = ratio === undefined ? pixelRatio() : ratio;
  canvas.width = Math.max(1, Math.floor(viewport.width * r));
  canvas.height = Math.max(1, Math.floor(viewport.height * r));
  canvas.style.width = Math.floor(viewport.width) + "px";
  canvas.style.height = Math.floor(viewport.height) + "px";

  const ctx = canvas.getContext("2d", { alpha: false });
  return pdfPage.render({
    canvasContext: ctx,
    viewport: viewport,
    transform: r === 1 ? null : [r, 0, 0, r, 0, 0],
    background: "#ffffff",
  });
}

/** Render to a detached canvas at a given scale — used for thumbnails and for
 *  the rasterising compressor. */
export async function renderToCanvas(pdfPage, meta, rotate, scale, maxPixels) {
  let s = scale;
  const probe = viewportFor(pdfPage, meta, rotate, 1);
  if (maxPixels) {
    const px = probe.width * s * (probe.height * s);
    if (px > maxPixels) s = s * Math.sqrt(maxPixels / px);
  }
  const viewport = viewportFor(pdfPage, meta, rotate, s);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pdfPage.render({ canvasContext: ctx, viewport: viewport, background: "#ffffff" }).promise;
  return { canvas: canvas, viewport: viewport, scale: s };
}

export function toGrayscale(canvas) {
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext("2d", { alpha: false });
  ctx.filter = "grayscale(1)";
  ctx.drawImage(canvas, 0, 0);
  return out;
}
