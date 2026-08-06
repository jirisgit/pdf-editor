/* Vector extraction: a page's operator list rebuilt as SVG.

   pdf.js dropped its SVG back end, so this walks the operator list itself. It
   covers what actually makes up vector artwork in a PDF — paths, clipping, line
   style, solid colours and axial/radial shadings — and leaves the two things that
   have their own extractors alone unless you ask for them (text, raster images).

   Coordinates stay in PDF user space; one root transform (the page's viewport)
   carries the y-flip and the page rotation. */
import { OPS } from "./pdfjs.js";
import { IDENTITY, compose, matrixToSvg, fmt } from "./matrix.js";
import { viewportFor } from "./geometry.js";
import { scanPlacements, imageToCanvas } from "./extract-images.js";

function hex(c) {
  const v = Math.max(0, Math.min(255, Math.round(c)));
  return v.toString(16).padStart(2, "0");
}
function rgbHex(args) {
  return "#" + hex(args[0]) + hex(args[1]) + hex(args[2]);
}
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const CAPS = ["butt", "round", "square"];
const JOINS = ["miter", "round", "bevel"];

function initialState() {
  return {
    ctm: IDENTITY,
    fill: "#000000",
    stroke: "#000000",
    fillPattern: null,
    lineWidth: 1,
    lineCap: 0,
    lineJoin: 0,
    miterLimit: 10,
    dash: null,
    dashPhase: 0,
    fillAlpha: 1,
    strokeAlpha: 1,
  };
}

function pathData(ops, args) {
  let d = "";
  let j = 0;
  /* PDF's `v` and `y` curves are defined against the current point, so it has to
     be tracked rather than leaned on SVG's shorthand commands. */
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;

  for (let i = 0; i < ops.length; i += 1) {
    switch (ops[i] | 0) {
      case OPS.moveTo: {
        cx = args[j];
        cy = args[j + 1];
        startX = cx;
        startY = cy;
        j += 2;
        d += "M" + fmt(cx) + " " + fmt(cy);
        break;
      }
      case OPS.lineTo: {
        cx = args[j];
        cy = args[j + 1];
        j += 2;
        d += "L" + fmt(cx) + " " + fmt(cy);
        break;
      }
      case OPS.curveTo: {
        d += "C" + fmt(args[j]) + " " + fmt(args[j + 1]) + " " + fmt(args[j + 2]) + " " + fmt(args[j + 3]) + " " + fmt(args[j + 4]) + " " + fmt(args[j + 5]);
        cx = args[j + 4];
        cy = args[j + 5];
        j += 6;
        break;
      }
      case OPS.curveTo2: {
        /* first control point is the current point */
        d += "C" + fmt(cx) + " " + fmt(cy) + " " + fmt(args[j]) + " " + fmt(args[j + 1]) + " " + fmt(args[j + 2]) + " " + fmt(args[j + 3]);
        cx = args[j + 2];
        cy = args[j + 3];
        j += 4;
        break;
      }
      case OPS.curveTo3: {
        /* second control point is the end point */
        d += "C" + fmt(args[j]) + " " + fmt(args[j + 1]) + " " + fmt(args[j + 2]) + " " + fmt(args[j + 3]) + " " + fmt(args[j + 2]) + " " + fmt(args[j + 3]);
        cx = args[j + 2];
        cy = args[j + 3];
        j += 4;
        break;
      }
      case OPS.closePath:
        d += "Z";
        cx = startX;
        cy = startY;
        break;
      case OPS.rectangle: {
        const x = args[j];
        const y = args[j + 1];
        const w = args[j + 2];
        const h = args[j + 3];
        j += 4;
        d += "M" + fmt(x) + " " + fmt(y) + "L" + fmt(x + w) + " " + fmt(y) + "L" + fmt(x + w) + " " + fmt(y + h) + "L" + fmt(x) + " " + fmt(y + h) + "Z";
        cx = x;
        cy = y;
        startX = x;
        startY = y;
        break;
      }
      default:
        break;
    }
  }
  return d;
}

function node(tag, attrs, children) {
  return { tag: tag, attrs: attrs || {}, children: children || null };
}

function serialize(n, indent) {
  const pad = "  ".repeat(indent);
  const attrs = Object.keys(n.attrs)
    .filter(function (k) {
      return n.attrs[k] !== undefined && n.attrs[k] !== null;
    })
    .map(function (k) {
      return " " + k + '="' + n.attrs[k] + '"';
    })
    .join("");

  if (n.text !== undefined) return pad + "<" + n.tag + attrs + ">" + esc(n.text) + "</" + n.tag + ">";
  if (!n.children || !n.children.length) return pad + "<" + n.tag + attrs + "/>";
  return (
    pad +
    "<" +
    n.tag +
    attrs +
    ">\n" +
    n.children
      .map(function (c) {
        return serialize(c, indent + 1);
      })
      .join("\n") +
    "\n" +
    pad +
    "</" +
    n.tag +
    ">"
  );
}

/**
 * Convert one page's vector content to SVG.
 * @returns {Promise<{svg: string, stats: object}>}
 */
export async function pageToSvg(pdfPage, meta, rotate, options) {
  const opts = options || {};
  const viewport = viewportFor(pdfPage, meta, rotate, 1);
  const opList = await pdfPage.getOperatorList();

  const defs = [];
  const root = node("g", { transform: matrixToSvg(viewport.transform) }, []);
  const groupStack = [root];
  const stateStack = [];
  let state = initialState();
  let pendingPath = null;
  let pendingClip = null;
  let clipCount = 0;
  const stats = { paths: 0, clips: 0, shadings: 0, skippedShadings: 0, texts: 0, images: 0 };

  /* Images are decoded up front so the walk below can stay synchronous. */
  const imageUrls = new Map();
  if (opts.includeImages) {
    const placements = await scanPlacements(pdfPage);
    for (const place of placements) {
      if (!place.objId || imageUrls.has(place.objId)) continue;
      const store = place.objId.startsWith("g_") ? null : pdfPage.objs;
      let data = null;
      try {
        data = place.inline || (store && store.has(place.objId) ? store.get(place.objId) : null);
      } catch (err) {
        data = null;
      }
      if (!data) continue;
      const canvas = imageToCanvas(data, place.mask);
      if (canvas) imageUrls.set(place.objId, canvas.toDataURL("image/png"));
    }
  }

  function current() {
    return groupStack[groupStack.length - 1];
  }
  function push(child) {
    current().children.push(child);
  }

  function strokeAttrs() {
    const a = {
      stroke: state.stroke,
      "stroke-width": fmt(state.lineWidth === 0 ? 0.4 : state.lineWidth),
      fill: "none",
    };
    if (state.lineCap) a["stroke-linecap"] = CAPS[state.lineCap] || "butt";
    if (state.lineJoin) a["stroke-linejoin"] = JOINS[state.lineJoin] || "miter";
    if (state.dash && state.dash.length) a["stroke-dasharray"] = state.dash.map(fmt).join(" ");
    if (state.dashPhase) a["stroke-dashoffset"] = fmt(state.dashPhase);
    if (state.strokeAlpha < 1) a["stroke-opacity"] = fmt(state.strokeAlpha);
    return a;
  }

  function paint(kind, evenOdd) {
    if (!pendingPath) return;
    const attrs = { d: pendingPath, transform: matrixToSvg(state.ctm) };

    if (kind === "fill" || kind === "fillStroke") {
      attrs.fill = state.fillPattern || state.fill;
      if (evenOdd) attrs["fill-rule"] = "evenodd";
      if (state.fillAlpha < 1) attrs["fill-opacity"] = fmt(state.fillAlpha);
    } else {
      attrs.fill = "none";
    }
    if (kind === "stroke" || kind === "fillStroke") Object.assign(attrs, strokeAttrs(), { fill: attrs.fill });

    push(node("path", attrs));
    stats.paths += 1;
  }

  function applyPendingClip() {
    if (!pendingClip || !pendingPath) {
      pendingClip = null;
      return;
    }
    clipCount += 1;
    const id = "clip" + clipCount;
    defs.push(
      node("clipPath", { id: id, clipPathUnits: "userSpaceOnUse" }, [
        node("path", { d: pendingPath, transform: matrixToSvg(state.ctm), "clip-rule": pendingClip === "evenodd" ? "evenodd" : undefined }),
      ])
    );
    const g = node("g", { "clip-path": "url(#" + id + ")" }, []);
    push(g);
    groupStack.push(g);
    stats.clips += 1;
    pendingClip = null;
  }

  function pushState() {
    stateStack.push({ state: Object.assign({}, state), depth: groupStack.length });
  }
  function popState() {
    const saved = stateStack.pop();
    if (!saved) return;
    state = saved.state;
    while (groupStack.length > saved.depth) groupStack.pop();
  }

  for (let i = 0; i < opList.fnArray.length; i += 1) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    switch (fn) {
      case OPS.save:
        pushState();
        break;
      case OPS.restore:
        popState();
        break;
      case OPS.transform:
        state.ctm = compose(args, state.ctm);
        break;

      case OPS.setLineWidth:
        state.lineWidth = args[0];
        break;
      case OPS.setLineCap:
        state.lineCap = args[0];
        break;
      case OPS.setLineJoin:
        state.lineJoin = args[0];
        break;
      case OPS.setMiterLimit:
        state.miterLimit = args[0];
        break;
      case OPS.setDash:
        state.dash = args[0] && args[0].length ? args[0] : null;
        state.dashPhase = args[1] || 0;
        break;
      case OPS.setStrokeRGBColor:
        state.stroke = rgbHex(args);
        break;
      case OPS.setFillRGBColor:
        state.fill = rgbHex(args);
        state.fillPattern = null;
        break;
      case OPS.setStrokeTransparent:
        state.strokeAlpha = 0;
        break;
      case OPS.setFillTransparent:
        state.fillAlpha = 0;
        break;
      case OPS.setGState:
        for (const pair of args[0] || []) {
          const key = pair[0];
          const value = pair[1];
          if (key === "LW") state.lineWidth = value;
          else if (key === "LC") state.lineCap = value;
          else if (key === "LJ") state.lineJoin = value;
          else if (key === "CA") state.strokeAlpha = value;
          else if (key === "ca") state.fillAlpha = value;
          else if (key === "D" && Array.isArray(value)) {
            state.dash = value[0] && value[0].length ? value[0] : null;
            state.dashPhase = value[1] || 0;
          }
        }
        break;

      case OPS.constructPath:
        pendingPath = pathData(args[0], args[1]);
        break;

      case OPS.clip:
        pendingClip = "nonzero";
        break;
      case OPS.eoClip:
        pendingClip = "evenodd";
        break;

      case OPS.stroke:
        paint("stroke", false);
        applyPendingClip();
        pendingPath = null;
        break;
      case OPS.closeStroke:
        pendingPath = pendingPath ? pendingPath + "Z" : pendingPath;
        paint("stroke", false);
        applyPendingClip();
        pendingPath = null;
        break;
      case OPS.fill:
        paint("fill", false);
        applyPendingClip();
        pendingPath = null;
        break;
      case OPS.eoFill:
        paint("fill", true);
        applyPendingClip();
        pendingPath = null;
        break;
      case OPS.fillStroke:
        paint("fillStroke", false);
        applyPendingClip();
        pendingPath = null;
        break;
      case OPS.eoFillStroke:
        paint("fillStroke", true);
        applyPendingClip();
        pendingPath = null;
        break;
      case OPS.closeFillStroke:
        pendingPath = pendingPath ? pendingPath + "Z" : pendingPath;
        paint("fillStroke", false);
        applyPendingClip();
        pendingPath = null;
        break;
      case OPS.closeEOFillStroke:
        pendingPath = pendingPath ? pendingPath + "Z" : pendingPath;
        paint("fillStroke", true);
        applyPendingClip();
        pendingPath = null;
        break;
      case OPS.endPath:
        applyPendingClip();
        pendingPath = null;
        break;

      case OPS.shadingFill: {
        const grad = shadingNode(args[0], defs.length);
        if (grad) {
          defs.push(grad.def);
          /* A shading fill covers the current clip region. */
          push(node("rect", { x: -20000, y: -20000, width: 40000, height: 40000, fill: "url(#" + grad.id + ")", transform: matrixToSvg(state.ctm) }));
          stats.shadings += 1;
        } else {
          stats.skippedShadings += 1;
        }
        break;
      }

      case OPS.paintFormXObjectBegin:
        pushState();
        if (args[0]) state.ctm = compose(args[0], state.ctm);
        if (args[1]) {
          const b = args[1];
          clipCount += 1;
          const id = "clip" + clipCount;
          defs.push(
            node("clipPath", { id: id, clipPathUnits: "userSpaceOnUse" }, [
              node("rect", { x: fmt(b[0]), y: fmt(b[1]), width: fmt(b[2] - b[0]), height: fmt(b[3] - b[1]), transform: matrixToSvg(state.ctm) }),
            ])
          );
          const g = node("g", { "clip-path": "url(#" + id + ")" }, []);
          push(g);
          groupStack.push(g);
        }
        break;
      case OPS.paintFormXObjectEnd:
        popState();
        break;
      case OPS.beginGroup:
        pushState();
        break;
      case OPS.endGroup:
        popState();
        break;

      case OPS.paintImageXObject:
      case OPS.paintImageMaskXObject: {
        if (!opts.includeImages) break;
        const url = imageUrls.get(args[0]);
        if (!url) break;
        push(
          node("image", {
            href: url,
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            preserveAspectRatio: "none",
            transform: matrixToSvg(compose([1, 0, 0, -1, 0, 1], state.ctm)),
          })
        );
        stats.images += 1;
        break;
      }

      default:
        break;
    }
  }

  if (opts.includeText) {
    const content = await pdfPage.getTextContent();
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      const style = (content.styles || {})[item.fontName] || {};
      root.children.push(
        Object.assign(
          node("text", {
            transform: matrixToSvg(item.transform) + " scale(1 -1)",
            "font-size": 1,
            "font-family": style.fontFamily || "sans-serif",
            fill: "#000000",
            "xml:space": "preserve",
          }),
          { text: item.str }
        )
      );
      stats.texts += 1;
    }
  }

  const svgNode = node(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      "xmlns:xlink": "http://www.w3.org/1999/xlink",
      width: fmt(viewport.width),
      height: fmt(viewport.height),
      viewBox: "0 0 " + fmt(viewport.width) + " " + fmt(viewport.height),
    },
    (defs.length ? [node("defs", {}, defs)] : []).concat([root])
  );

  return { svg: '<?xml version="1.0" encoding="UTF-8"?>\n' + serialize(svgNode, 0) + "\n", stats: stats };
}

/** ["RadialAxial", "axial"|"radial", bbox, colorStops, p0, p1, r0, r1] */
function shadingNode(ir, seq) {
  if (!ir || ir[0] !== "RadialAxial") return null;
  const type = ir[1];
  const stops = ir[3] || [];
  const p0 = ir[4];
  const p1 = ir[5];
  const id = "grad" + seq;

  const stopNodes = stops.map(function (s) {
    return node("stop", { offset: fmt(s[0]), "stop-color": s[1] });
  });

  if (type === "axial") {
    return {
      id: id,
      def: node("linearGradient", { id: id, gradientUnits: "userSpaceOnUse", x1: fmt(p0[0]), y1: fmt(p0[1]), x2: fmt(p1[0]), y2: fmt(p1[1]) }, stopNodes),
    };
  }
  if (type === "radial") {
    return {
      id: id,
      def: node(
        "radialGradient",
        { id: id, gradientUnits: "userSpaceOnUse", cx: fmt(p1[0]), cy: fmt(p1[1]), r: fmt(ir[7]), fx: fmt(p0[0]), fy: fmt(p0[1]) },
        stopNodes
      ),
    };
  }
  return null;
}
