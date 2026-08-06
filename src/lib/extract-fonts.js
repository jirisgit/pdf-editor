/* Pulling the embedded font programs out of a document.

   pdf.js hands the main thread a translated font for every face a page sets text
   in — that is what it feeds to the browser's FontFace. `data` holds the actual
   font file, kept alive by the fontExtraProperties flag in pdfjs.js.

   Two caveats the UI repeats, because they matter to anyone planning to use the
   file somewhere else:

   · pdf.js rebuilds what it finds. A Type 1 or bare CFF font comes back as
     OpenType, because that is what a browser can load. It is the same outlines,
     not the same bytes.
   · a font the document only *names* (the base-14, or anything the author left
     unembedded) has no file in the PDF at all. Those are listed as missing. */
import { yieldToUi } from "./util.js";
import { objectFor } from "./extract-images.js";

/** Extension for what pdf.js produced, read from the sfnt tag rather than from
 *  the mimetype — pdf.js labels everything it rebuilds "font/opentype", but a
 *  0x00010000 wrapper with glyf outlines is a .ttf and naming it .otf confuses
 *  font tools. */
function extensionFor(bytes, mimetype) {
  if (bytes && bytes.length >= 4) {
    const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (tag === "OTTO") return "otf";
    if (tag === "wOFF") return "woff";
    if (tag === "wOF2") return "woff2";
    if (tag === "ttcf") return "ttc";
    if (tag === "true" || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return "ttf";
    if (tag === "%!PS") return "pfb";
  }
  if (mimetype && mimetype.indexOf("opentype") !== -1) return "otf";
  return "ttf";
}

function cleanName(name) {
  /* embedded names are usually subset-tagged: ABCDEF+Helvetica-Bold */
  return String(name || "font").replace(/^[A-Z]{6}\+/, "");
}

/**
 * Every face used by the given working pages.
 * @returns {Promise<Array<{id, name, type, subtype, embedded, bytes, extension,
 *                          pages, glyphSpace}>>}
 */
export async function extractFonts(session, pages, onProgress) {
  const found = new Map();

  for (let i = 0; i < pages.length; i += 1) {
    const wp = pages[i];
    if (!wp.blank) {
      const pdfPage = await session.getPdfPage(wp.srcId, wp.index);

      /* the operator list is what makes the worker send fonts across */
      await pdfPage.getOperatorList();
      const content = await pdfPage.getTextContent();

      const used = new Set();
      for (const item of content.items) if (item.fontName) used.add(item.fontName);

      for (const loadedName of used) {
        const key = wp.srcId + ":" + loadedName;
        const hit = found.get(key);
        if (hit) {
          hit.pages.add(i + 1);
          continue;
        }

        /* getOperatorList returns before the worker's fonts finish binding on
           this side, so ask for the object and wait rather than peeking */
        const font = await objectFor(pdfPage, loadedName);

        const style = (content.styles || {})[loadedName] || {};
        const embedded = Boolean(font && font.data && font.data.length && !font.missingFile);

        found.set(key, {
          id: key,
          loadedName: loadedName,
          name: cleanName(font ? font.name : style.fontFamily),
          family: style.fontFamily || "",
          type: font ? font.type || "" : "",
          subtype: font ? font.subtype || "" : "",
          vertical: Boolean(style.vertical),
          embedded: embedded,
          bytes: embedded ? font.data : null,
          extension: embedded ? extensionFor(font.data, font.mimetype) : null,
          mimetype: font ? font.mimetype || "" : "",
          pages: new Set([i + 1]),
          runs: 0,
        });
      }

      for (const item of content.items) {
        if (!item.str || !item.fontName) continue;
        const entry = found.get(wp.srcId + ":" + item.fontName);
        if (entry) entry.runs += 1;
      }
    }

    if (onProgress) onProgress((i + 1) / pages.length);
    await yieldToUi();
  }

  return Array.from(found.values())
    .map(function (f) {
      return Object.assign({}, f, { pageCount: f.pages.size, pages: Array.from(f.pages) });
    })
    .sort(function (a, b) {
      return b.runs - a.runs;
    });
}

export function fontFileName(entry, docName) {
  const base = String(docName || "document") + "-" + entry.name.replace(/[^A-Za-z0-9_-]+/g, "-");
  return base + "." + (entry.extension || "ttf");
}
