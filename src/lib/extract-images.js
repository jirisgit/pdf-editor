/* Pulling the raster images back out of a page.

   pdf.js hands decoded image XObjects to the main thread while it builds a page's
   operator list. We walk that list, track the CTM so we know how large each image
   is actually placed, and decode the pixels ourselves — the same three layouts
   pdf.js's own canvas backend handles (1bpp, RGB, RGBA) plus stencil masks. */
import { OPS } from "./pdfjs.js";
import { IDENTITY, compose, scaleOf } from "./matrix.js";

/* pdf.js ImageKind */
const GRAYSCALE_1BPP = 1;
const RGB_24BPP = 2;
const RGBA_32BPP = 3;

/** Walk a page's operator list and report every image placement with its CTM. */
export async function scanPlacements(pdfPage) {
  const opList = await pdfPage.getOperatorList();
  const placements = [];
  const stack = [];
  let ctm = IDENTITY;

  for (let i = 0; i < opList.fnArray.length; i += 1) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || IDENTITY;
    else if (fn === OPS.transform) ctm = compose(args, ctm);
    else if (fn === OPS.paintImageXObject || fn === OPS.paintImageMaskXObject) {
      placements.push({ objId: args[0], ctm: ctm, mask: fn === OPS.paintImageMaskXObject, inline: null });
    } else if (fn === OPS.paintImageXObjectRepeat) {
      placements.push({ objId: args[0], ctm: ctm, mask: false, inline: null });
    } else if (fn === OPS.paintInlineImageXObject) {
      placements.push({ objId: null, ctm: ctm, mask: false, inline: args[0] });
    }
  }
  return placements;
}

/** Resolve one worker-side object (image or font) by id, waiting for it to
 *  arrive. Ids beginning "g_" are document-wide and live on the page proxy's
 *  commonObjs — the document proxy has no such store. */
export function objectFor(pdfPage, objId) {
  const store = objId.startsWith("g_") ? pdfPage.commonObjs : pdfPage.objs;
  return new Promise(function (resolve) {
    let settled = false;
    const timer = setTimeout(function () {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 20000);
    try {
      store.get(objId, function (data) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(data);
      });
    } catch (err) {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

export function imageToCanvas(img, isMask) {
  const width = img.width;
  const height = img.height;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0);
    return canvas;
  }
  if (!img.data) return null;

  const out = ctx.createImageData(width, height);
  const dest = new Uint32Array(out.data.buffer);
  const src = img.data;

  if (isMask) {
    /* stencil mask: a clear bit paints, a set bit is transparent */
    let pos = 0;
    for (let y = 0; y < height; y += 1) {
      let mask = 0;
      let byte = 0;
      for (let x = 0; x < width; x += 1) {
        if (mask === 0) {
          byte = src[pos];
          pos += 1;
          mask = 128;
        }
        dest[y * width + x] = byte & mask ? 0x00000000 : 0xff000000;
        mask >>= 1;
      }
    }
  } else if (img.kind === GRAYSCALE_1BPP) {
    let pos = 0;
    for (let y = 0; y < height; y += 1) {
      let mask = 0;
      let byte = 0;
      for (let x = 0; x < width; x += 1) {
        if (mask === 0) {
          byte = src[pos];
          pos += 1;
          mask = 128;
        }
        dest[y * width + x] = byte & mask ? 0xffffffff : 0xff000000;
        mask >>= 1;
      }
    }
  } else if (img.kind === RGB_24BPP) {
    const bytes = out.data;
    let s = 0;
    let d = 0;
    for (let i = 0; i < width * height; i += 1) {
      bytes[d] = src[s];
      bytes[d + 1] = src[s + 1];
      bytes[d + 2] = src[s + 2];
      bytes[d + 3] = 255;
      s += 3;
      d += 4;
    }
  } else if (img.kind === RGBA_32BPP) {
    out.data.set(src.subarray(0, width * height * 4));
  } else {
    return null;
  }

  ctx.putImageData(out, 0, 0);
  return canvas;
}

/**
 * Extract every distinct image used by the given working pages.
 * @returns {Promise<Array>} entries with a canvas, pixel size and placement info
 */
export async function extractImages(session, pages, onProgress) {
  const seen = new Map();
  const results = [];

  for (let i = 0; i < pages.length; i += 1) {
    const wp = pages[i];
    if (wp.blank) {
      if (onProgress) onProgress((i + 1) / pages.length);
      continue;
    }
    const pdfPage = await session.getPdfPage(wp.srcId, wp.index);
    const placements = await scanPlacements(pdfPage);

    for (const place of placements) {
      const key = place.objId ? wp.srcId + ":" + wp.index + ":" + place.objId : null;
      if (key && seen.has(key)) {
        seen.get(key).uses += 1;
        continue;
      }

      const data = place.inline || (place.objId ? await objectFor(pdfPage, place.objId) : null);
      if (!data || !data.width) continue;

      const canvas = imageToCanvas(data, place.mask);
      if (!canvas) continue;

      const [placedW, placedH] = scaleOf(place.ctm);
      const entry = {
        id: (place.objId || "inline") + "-" + results.length,
        pageNumber: i + 1,
        canvas: canvas,
        width: data.width,
        height: data.height,
        mask: place.mask,
        placedWidth: placedW,
        placedHeight: placedH,
        dpi: placedW > 0.01 ? Math.round(data.width / (placedW / 72)) : null,
        uses: 1,
      };
      results.push(entry);
      if (key) seen.set(key, entry);
    }

    if (onProgress) onProgress((i + 1) / pages.length);
  }

  return results;
}
