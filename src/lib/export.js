/* Assembling the output file.

   Pages are copied out of their original documents with pdf-lib, so text, fonts,
   vectors and images survive untouched; only the page order, rotation and any
   annotations the user drew are new. */
import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  setLineWidth,
  setLineCap,
  setLineJoin,
  setStrokingColor,
  setFillingColor,
  setGraphicsState,
  moveTo,
  lineTo,
  closePath,
  endPath,
  stroke,
  fill,
  LineCapStyle,
  LineJoinStyle,
  BlendMode,
  PDFName,
  PDFDict,
  PDFOperator,
  PDFOperatorNames,
  appendBezierCurve,
  fillAndStroke,
} from "pdf-lib";
import { finalRotation, viewportFor } from "./geometry.js";
import { fontBytes, fontName, isGoogle } from "./fonts.js";
import { TEXT_ASCENT, TEXT_LINE, arrowHead, cornerRadius, gradientAxis, roundRectPath } from "./annots.js";
import { yieldToUi } from "./util.js";

export const PRODUCER = "Folio";

const STANDARD = {
  helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
};

export function hexToRgb(hex) {
  const h = String(hex || "#000000").replace("#", "");
  const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return rgb(0, 0, 0);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** The base-14 fonts only cover WinAnsi. Rather than fail the whole export on one
 *  stray glyph, swap what cannot be encoded for "?" and report the count. */
export function encodable(font, text) {
  try {
    font.encodeText(text);
    return { text: text, dropped: 0 };
  } catch (e) {
    let out = "";
    let dropped = 0;
    for (const ch of text) {
      try {
        font.encodeText(ch);
        out += ch;
      } catch (inner) {
        out += "?";
        dropped += 1;
      }
    }
    return { text: out, dropped: dropped };
  }
}

function rgbTriple(hex) {
  const c = hexToRgb(hex);
  return [c.red, c.green, c.blue];
}

/** Register an axial shading pattern on a page and return its resource name.
 *  Pattern space is the page's default user space, which is the space the
 *  converted display points are already in. */
function addGradientPattern(doc, page, from, to, axis) {
  const fn = doc.context.register(
    doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: rgbTriple(from), C1: rgbTriple(to), N: 1 })
  );
  const shading = doc.context.register(
    doc.context.obj({
      ShadingType: 2,
      ColorSpace: "DeviceRGB",
      Coords: [axis.x1, axis.y1, axis.x2, axis.y2],
      Function: fn,
      Extend: [true, true],
    })
  );
  const pattern = doc.context.register(doc.context.obj({ PatternType: 2, Shading: shading }));

  const resources = page.node.normalizedEntries().Resources;
  /* lookupMaybe, not lookup: the page usually has no /Pattern dictionary yet and
     the typed lookup throws on a missing key rather than returning undefined */
  let patterns = resources.lookupMaybe(PDFName.of("Pattern"), PDFDict);
  if (!patterns) {
    patterns = doc.context.obj({});
    resources.set(PDFName.of("Pattern"), patterns);
  }
  let n = 0;
  let key = PDFName.of("FolioGrad0");
  while (patterns.has(key)) {
    n += 1;
    key = PDFName.of("FolioGrad" + n);
  }
  patterns.set(key, pattern);
  return key;
}

/** Push a display-space path (from roundRectPath) as content-stream operators. */
function pathOperators(segments, viewport) {
  const ops = [];
  for (const seg of segments) {
    if (seg[0] === "M") {
      const p = viewport.convertToPdfPoint(seg[1], seg[2]);
      ops.push(moveTo(p[0], p[1]));
    } else if (seg[0] === "L") {
      const p = viewport.convertToPdfPoint(seg[1], seg[2]);
      ops.push(lineTo(p[0], p[1]));
    } else if (seg[0] === "C") {
      const c1 = viewport.convertToPdfPoint(seg[1], seg[2]);
      const c2 = viewport.convertToPdfPoint(seg[3], seg[4]);
      const end = viewport.convertToPdfPoint(seg[5], seg[6]);
      ops.push(appendBezierCurve(c1[0], c1[1], c2[0], c2[1], end[0], end[1]));
    } else {
      ops.push(closePath());
    }
  }
  return ops;
}

/** A stand-in viewport for blank pages, which have no pdf.js page behind them. */
function flatViewport(height) {
  return {
    convertToPdfPoint: function (x, y) {
      return [x, height - y];
    },
  };
}

/**
 * Build a PDF from a list of working pages.
 * @returns {Promise<{bytes: Uint8Array, droppedChars: number}>}
 */
export async function assemble(session, options) {
  const opts = options || {};
  const pages = opts.pages || session.state.pages;
  const onProgress = opts.onProgress;

  const out = await PDFDocument.create();
  const loaded = new Map();
  const fonts = new Map();
  let droppedChars = 0;
  const missingFonts = [];
  let fontkitReady = false;

  async function sourceDoc(srcId) {
    if (loaded.has(srcId)) return loaded.get(srcId);
    const src = session.state.sources[srcId];
    const doc = await PDFDocument.load(src.bytes, { ignoreEncryption: true, updateMetadata: false });
    loaded.set(srcId, doc);
    return doc;
  }

  async function fontFor(a) {
    if (isGoogle(a.family)) {
      if (fonts.has(a.family)) return fonts.get(a.family);
      try {
        const bytes = await fontBytes(a.family);
        if (!fontkitReady) {
          /* fontkit is half a megabyte and only custom faces need it, so it is
             a separate chunk that loads the first time one is embedded */
          const mod = await import("@pdf-lib/fontkit");
          out.registerFontkit(mod.default || mod);
          fontkitReady = true;
        }
        /* subset: only the glyphs actually used travel with the file */
        const embedded = await out.embedFont(bytes, { subset: true });
        fonts.set(a.family, embedded);
        return embedded;
      } catch (err) {
        /* offline, blocked, or the mirror moved — say so and carry on in Helvetica */
        if (missingFonts.indexOf(fontName(a.family)) === -1) missingFonts.push(fontName(a.family));
      }
    }

    const family = STANDARD[a.family] ? a.family : "helvetica";
    const idx = (a.bold ? 1 : 0) + (a.italic ? 2 : 0);
    const name = STANDARD[family][idx];
    if (!fonts.has(name)) fonts.set(name, await out.embedFont(name));
    return fonts.get(name);
  }

  /* One copyPages call per source keeps the object graph small. */
  const plan = new Map();
  for (const wp of pages) {
    if (wp.blank) continue;
    if (!plan.has(wp.srcId)) plan.set(wp.srcId, []);
    plan.get(wp.srcId).push(wp.index);
  }
  const copied = new Map();
  for (const [srcId, indices] of plan) {
    const doc = await sourceDoc(srcId);
    copied.set(srcId, await out.copyPages(doc, indices));
  }

  const cursor = new Map();
  for (let i = 0; i < pages.length; i += 1) {
    const wp = pages[i];
    let page;
    let viewport;

    if (wp.blank) {
      page = out.addPage([wp.width, wp.height]);
      viewport = flatViewport(wp.height);
    } else {
      const k = cursor.get(wp.srcId) || 0;
      cursor.set(wp.srcId, k + 1);
      page = out.addPage(copied.get(wp.srcId)[k]);
      const meta = session.metaFor(wp);
      page.setRotation(degrees(finalRotation(meta, wp.rotate)));
    }

    const list = session.annotsFor(wp.id);
    if (list.length) {
      if (!viewport) {
        const pdfPage = await session.getPdfPage(wp.srcId, wp.index);
        viewport = viewportFor(pdfPage, session.metaFor(wp), wp.rotate, 1);
      }
      const rot = wp.blank ? 0 : finalRotation(session.metaFor(wp), wp.rotate);
      droppedChars += await drawAnnotations(out, page, list, viewport, rot, fontFor);
    }

    if (onProgress) onProgress((i + 1) / pages.length);
    if (i % 12 === 11) await yieldToUi();
  }

  applyMetadata(out, opts.metadata);
  const bytes = await out.save({ useObjectStreams: true });
  return { bytes: bytes, droppedChars: droppedChars, missingFonts: missingFonts };
}

export function applyMetadata(doc, meta) {
  const m = meta || {};
  doc.setProducer(PRODUCER);
  doc.setCreator(PRODUCER);
  doc.setModificationDate(new Date());
  if (m.title !== undefined) doc.setTitle(m.title || "");
  if (m.author !== undefined) doc.setAuthor(m.author || "");
  if (m.subject !== undefined) doc.setSubject(m.subject || "");
  if (m.keywords !== undefined) doc.setKeywords(m.keywords ? m.keywords.split(/\s*,\s*/).filter(Boolean) : []);
}

/** Draw one page's annotations. Returns how many characters had to be replaced. */
export async function drawAnnotations(doc, page, list, viewport, rotation, fontFor) {
  let dropped = 0;
  const angle = degrees(rotation);

  for (const a of list) {
    if (a.type === "highlight") {
      const [x, y] = viewport.convertToPdfPoint(a.x, a.y + a.height);
      page.drawRectangle({
        x: x,
        y: y,
        width: a.width,
        height: a.height,
        rotate: angle,
        color: hexToRgb(a.color),
        opacity: a.opacity === undefined ? 1 : a.opacity,
        blendMode: BlendMode.Multiply,
      });
    } else if (a.type === "redact") {
      const [x, y] = viewport.convertToPdfPoint(a.x, a.y + a.height);
      page.drawRectangle({ x: x, y: y, width: a.width, height: a.height, rotate: angle, color: rgb(0, 0, 0) });
    } else if (a.type === "rect") {
      const radius = cornerRadius(a);
      if (!radius && !a.gradient) {
        const [x, y] = viewport.convertToPdfPoint(a.x, a.y + a.height);
        page.drawRectangle({
          x: x,
          y: y,
          width: a.width,
          height: a.height,
          rotate: angle,
          color: a.fill ? hexToRgb(a.fill) : undefined,
          opacity: a.fill ? a.opacity : undefined,
          borderColor: a.strokeWidth > 0 ? hexToRgb(a.stroke) : undefined,
          borderWidth: a.strokeWidth > 0 ? a.strokeWidth : undefined,
          borderOpacity: a.strokeWidth > 0 ? a.opacity : undefined,
        });
      } else {
        /* rounded corners and gradients need a real path and, for the gradient,
           a shading pattern — neither is expressible through drawRectangle */
        const box = { x: a.x, y: a.y, width: a.width, height: a.height };
        const stroked = a.strokeWidth > 0;
        const filled = Boolean(a.gradient || a.fill);
        const ops = [pushGraphicsState()];

        const opacity = a.opacity === undefined ? 1 : a.opacity;
        if (opacity < 1) {
          const gsKey = page.node.newExtGState("FolioGS", doc.context.register(doc.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity })));
          ops.push(setGraphicsState(gsKey));
        }

        if (a.gradient) {
          const axisDisplay = gradientAxis(box, a.gradient.angle);
          const p1 = viewport.convertToPdfPoint(axisDisplay.x1, axisDisplay.y1);
          const p2 = viewport.convertToPdfPoint(axisDisplay.x2, axisDisplay.y2);
          const key = addGradientPattern(doc, page, a.gradient.from, a.gradient.to, { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] });
          ops.push(PDFOperator.of(PDFOperatorNames.NonStrokingColorspace, [PDFName.of("Pattern")]));
          ops.push(PDFOperator.of(PDFOperatorNames.NonStrokingColorN, [key]));
        } else if (a.fill) {
          ops.push(setFillingColor(hexToRgb(a.fill)));
        }

        if (stroked) {
          ops.push(setStrokingColor(hexToRgb(a.stroke)));
          ops.push(setLineWidth(a.strokeWidth));
          ops.push(setLineJoin(LineJoinStyle.Round));
        }

        ops.push.apply(ops, pathOperators(roundRectPath(box, radius), viewport));
        if (filled && stroked) ops.push(fillAndStroke());
        else if (filled) ops.push(fill());
        else if (stroked) ops.push(stroke());
        else ops.push(endPath());
        ops.push(popGraphicsState());
        page.pushOperators.apply(page, ops);
      }
    } else if (a.type === "ellipse") {
      const [x, y] = viewport.convertToPdfPoint(a.x + a.width / 2, a.y + a.height / 2);
      page.drawEllipse({
        x: x,
        y: y,
        xScale: Math.abs(a.width / 2),
        yScale: Math.abs(a.height / 2),
        rotate: angle,
        color: a.fill ? hexToRgb(a.fill) : undefined,
        opacity: a.fill ? a.opacity : undefined,
        borderColor: a.strokeWidth > 0 ? hexToRgb(a.stroke) : undefined,
        borderWidth: a.strokeWidth > 0 ? a.strokeWidth : undefined,
        borderOpacity: a.strokeWidth > 0 ? a.opacity : undefined,
      });
    } else if (a.type === "line") {
      const [x1, y1] = viewport.convertToPdfPoint(a.x1, a.y1);
      const [x2, y2] = viewport.convertToPdfPoint(a.x2, a.y2);
      page.drawLine({
        start: { x: x1, y: y1 },
        end: { x: x2, y: y2 },
        thickness: a.strokeWidth,
        color: hexToRgb(a.stroke),
        lineCap: LineCapStyle.Round,
      });
      if (a.arrow) {
        const head = arrowHead(a).map(function (p) {
          return viewport.convertToPdfPoint(p[0], p[1]);
        });
        page.pushOperators(
          pushGraphicsState(),
          setFillingColor(hexToRgb(a.stroke)),
          moveTo(head[0][0], head[0][1]),
          lineTo(head[1][0], head[1][1]),
          lineTo(head[2][0], head[2][1]),
          closePath(),
          fill(),
          popGraphicsState()
        );
      }
    } else if (a.type === "ink") {
      if (a.points.length < 1) continue;
      const ops = [
        pushGraphicsState(),
        setStrokingColor(hexToRgb(a.stroke)),
        setLineWidth(Math.max(0.2, a.strokeWidth)),
        setLineCap(LineCapStyle.Round),
        setLineJoin(LineJoinStyle.Round),
      ];
      a.points.forEach(function (p, i) {
        const [x, y] = viewport.convertToPdfPoint(p[0], p[1]);
        ops.push(i === 0 ? moveTo(x, y) : lineTo(x, y));
      });
      if (a.points.length === 1) {
        const [x, y] = viewport.convertToPdfPoint(a.points[0][0], a.points[0][1]);
        ops.push(lineTo(x + 0.01, y));
      }
      ops.push(stroke(), popGraphicsState());
      page.pushOperators.apply(page, ops);
    } else if (a.type === "text") {
      const font = await fontFor(a);
      const lines = String(a.text || "").split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        if (!lines[i]) continue;
        const safe = encodable(font, lines[i]);
        dropped += safe.dropped;
        const [x, y] = viewport.convertToPdfPoint(a.x, a.y + a.size * TEXT_ASCENT + i * a.size * TEXT_LINE);
        page.drawText(safe.text, {
          x: x,
          y: y,
          size: a.size,
          font: font,
          color: hexToRgb(a.color),
          rotate: angle,
        });
      }
    } else if (a.type === "image" && a.src) {
      const bytes = dataUrlToBytes(a.src.dataUrl);
      const embedded = a.src.format === "jpg" ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
      const [x, y] = viewport.convertToPdfPoint(a.x, a.y + a.height);
      page.drawImage(embedded, { x: x, y: y, width: a.width, height: a.height, rotate: angle, opacity: a.opacity });
    }
  }

  return dropped;
}
