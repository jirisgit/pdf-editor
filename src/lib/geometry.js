/* Page geometry.

   Two coordinate spaces exist in this app and mixing them up is the classic way
   to put a signature upside down on a rotated page:

   · display space — what the user sees and clicks. Origin top-left, y grows
     downward, units are PDF points at zoom 1, dimensions already account for the
     page's total rotation. Every annotation is stored in this space.
   · user space — what goes in the content stream. Origin bottom-left, y grows
     upward, unrotated, offset by the crop box origin.

   Points are converted with pdf.js's own viewport inverse (exact, and it already
   knows about crop boxes); orientation of glyphs and images is the rotation angle
   itself, counter-clockwise, which is what pdf-lib's `rotate` option wants. */

export function normRotation(deg) {
  return (((Math.round(deg / 90) * 90) % 360) + 360) % 360;
}

/** Total rotation of a working page: the source page's own /Rotate plus ours. */
export function finalRotation(meta, delta) {
  return normRotation((meta.rotate || 0) + (delta || 0));
}

/** Size of the page as displayed, in points, at the given total rotation. */
export function displaySize(meta, delta) {
  const rot = finalRotation(meta, delta);
  const swap = rot === 90 || rot === 270;
  return {
    width: swap ? meta.height : meta.width,
    height: swap ? meta.width : meta.height,
    rotation: rot,
  };
}

/** A pdf.js viewport for a working page — the single source of truth for both
 *  rendering and coordinate conversion. */
export function viewportFor(pdfPage, meta, delta, scale) {
  return pdfPage.getViewport({ scale: scale || 1, rotation: finalRotation(meta, delta) });
}

/* Points are converted with `viewport.convertToPdfPoint(x, y)` at the call sites.
   Rectangles and images are anchored at their display bottom-left corner: that is
   the corner pdf-lib grows a shape from once `rotate` is applied. */
