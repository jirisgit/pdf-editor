/* The annotation model and its canvas painter.

   Everything is stored in display space (see geometry.js): points at zoom 1 with
   the origin at the top-left of the page as the user sees it. The painter below
   and the exporter in export.js share TEXT_ASCENT / TEXT_LINE so a text box lands
   on screen exactly where it lands in the saved file. */
import { uid } from "./util.js";
import { familyCss as lookupCss, isGoogle } from "./fonts.js";

export const TEXT_ASCENT = 0.8;
export const TEXT_LINE = 1.18;

/* Annotation ink is user content, not brand: a plain, high-contrast set. */
export const PALETTE = ["#141420", "#c0392b", "#1f6feb", "#0f9d58", "#f2b705", "#ffffff"];
export const HIGHLIGHT_PALETTE = ["#f7e733", "#7ee787", "#7cc7ff", "#ff9de0", "#ffb27a"];

export function familyCss(value) {
  return lookupCss(value);
}

/** Corner radius can never exceed half the shorter side. */
export function cornerRadius(a) {
  const r = a.radius || 0;
  if (r <= 0) return 0;
  return Math.min(r, Math.abs(a.width) / 2, Math.abs(a.height) / 2);
}

/** The two ends of a gradient axis across a box, in the box's own space.
 *  Angle is degrees clockwise from "left to right". */
export function gradientAxis(box, angle) {
  const rad = ((angle || 0) * Math.PI) / 180;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  /* project the box onto the axis so the ramp spans it exactly */
  const half = (Math.abs(box.width * Math.cos(rad)) + Math.abs(box.height * Math.sin(rad))) / 2;
  const dx = Math.cos(rad) * half;
  const dy = Math.sin(rad) * half;
  return { x1: cx - dx, y1: cy - dy, x2: cx + dx, y2: cy + dy };
}

/** A rounded rectangle as move/line/curve segments in display space. Affine
 *  transforms map bezier control points directly, so the same segment list is
 *  what the exporter pushes into the content stream. */
export function roundRectPath(box, radius) {
  const r = Math.max(0, Math.min(radius, Math.abs(box.width) / 2, Math.abs(box.height) / 2));
  const x = box.x;
  const y = box.y;
  const w = box.width;
  const h = box.height;
  if (r <= 0.01) {
    return [
      ["M", x, y],
      ["L", x + w, y],
      ["L", x + w, y + h],
      ["L", x, y + h],
      ["Z"],
    ];
  }
  const k = r * 0.5522847498; /* circular arc as a cubic */
  return [
    ["M", x + r, y],
    ["L", x + w - r, y],
    ["C", x + w - r + k, y, x + w, y + r - k, x + w, y + r],
    ["L", x + w, y + h - r],
    ["C", x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h],
    ["L", x + r, y + h],
    ["C", x + r - k, y + h, x, y + h - r + k, x, y + h - r],
    ["L", x, y + r],
    ["C", x, y + r - k, x + r - k, y, x + r, y],
    ["Z"],
  ];
}

export function makeAnnot(type, props) {
  return Object.assign({ id: uid("an"), type: type }, props);
}

export function isBoxed(a) {
  return a.type === "rect" || a.type === "ellipse" || a.type === "highlight" || a.type === "redact" || a.type === "image";
}

export function bounds(a) {
  if (isBoxed(a)) return { x: a.x, y: a.y, width: a.width, height: a.height };
  if (a.type === "line") {
    return {
      x: Math.min(a.x1, a.x2),
      y: Math.min(a.y1, a.y2),
      width: Math.abs(a.x2 - a.x1),
      height: Math.abs(a.y2 - a.y1),
    };
  }
  if (a.type === "ink") {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of a.points) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    if (minX === Infinity) return { x: 0, y: 0, width: 0, height: 0 };
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }
  if (a.type === "text") {
    const lines = String(a.text || "").split("\n");
    return {
      x: a.x,
      y: a.y,
      width: a.width || measureText(lines, a),
      height: Math.max(1, lines.length) * a.size * TEXT_LINE,
    };
  }
  return { x: 0, y: 0, width: 0, height: 0 };
}

let measureCtx = null;
export function measureText(lines, a) {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  measureCtx.font = fontShorthand(a, 1);
  let w = 0;
  for (const line of lines) w = Math.max(w, measureCtx.measureText(line).width);
  return Math.ceil(w) + 2;
}

export function fontShorthand(a, scale) {
  const parts = [];
  /* A Google face is embedded at the single weight its file carries, so the
     preview must not synthesise a bolder or slanted one — it would not match. */
  const custom = isGoogle(a.family);
  if (a.italic && !custom) parts.push("italic");
  if (a.bold && !custom) parts.push("700");
  parts.push(a.size * scale + "px");
  parts.push(familyCss(a.family));
  return parts.join(" ");
}

export function translate(a, dx, dy) {
  if (a.type === "line") return Object.assign({}, a, { x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy });
  if (a.type === "ink")
    return Object.assign({}, a, {
      points: a.points.map(function (p) {
        return [p[0] + dx, p[1] + dy];
      }),
    });
  return Object.assign({}, a, { x: a.x + dx, y: a.y + dy });
}

/** Scale an annotation into a new bounding box (used by the resize handles). */
export function fitTo(a, box) {
  const b = bounds(a);
  const sx = b.width ? box.width / b.width : 1;
  const sy = b.height ? box.height / b.height : 1;

  if (a.type === "line") {
    return Object.assign({}, a, {
      x1: box.x + (a.x1 - b.x) * sx,
      y1: box.y + (a.y1 - b.y) * sy,
      x2: box.x + (a.x2 - b.x) * sx,
      y2: box.y + (a.y2 - b.y) * sy,
    });
  }
  if (a.type === "ink") {
    return Object.assign({}, a, {
      points: a.points.map(function (p) {
        return [box.x + (p[0] - b.x) * sx, box.y + (p[1] - b.y) * sy];
      }),
    });
  }
  if (a.type === "text") {
    return Object.assign({}, a, { x: box.x, y: box.y, size: Math.max(4, a.size * sy) });
  }
  return Object.assign({}, a, box);
}

export function hitTest(a, x, y, tol) {
  const t = tol || 4;
  if (a.type === "line") {
    return distToSegment(x, y, a.x1, a.y1, a.x2, a.y2) <= Math.max(t, (a.strokeWidth || 1) * 1.5);
  }
  if (a.type === "ink") {
    for (let i = 1; i < a.points.length; i += 1) {
      const p = a.points[i - 1];
      const q = a.points[i];
      if (distToSegment(x, y, p[0], p[1], q[0], q[1]) <= Math.max(t, (a.strokeWidth || 1) * 1.5)) return true;
    }
    return a.points.length === 1 && Math.hypot(x - a.points[0][0], y - a.points[0][1]) <= t * 2;
  }
  const b = bounds(a);
  return x >= b.x - t && x <= b.x + b.width + t && y >= b.y - t && y <= b.y + b.height + t;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  let t = len === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/* ── painting ──────────────────────────────────────────────────────── */

/** Paint a page's annotations onto a 2D context already scaled to `scale`
 *  device-independent pixels per point. */
export function paintAnnots(ctx, list, scale, images) {
  for (const a of list) paintOne(ctx, a, scale, images);
}

function paintOne(ctx, a, scale, images) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (a.type === "highlight") {
    ctx.globalAlpha = a.opacity === undefined ? 0.35 : a.opacity;
    ctx.fillStyle = a.color;
    ctx.fillRect(a.x * scale, a.y * scale, a.width * scale, a.height * scale);
  } else if (a.type === "redact") {
    ctx.fillStyle = "#000000";
    ctx.fillRect(a.x * scale, a.y * scale, a.width * scale, a.height * scale);
  } else if (a.type === "rect") {
    ctx.globalAlpha = a.opacity === undefined ? 1 : a.opacity;
    const box = { x: a.x * scale, y: a.y * scale, width: a.width * scale, height: a.height * scale };

    ctx.beginPath();
    for (const seg of roundRectPath(box, cornerRadius(a) * scale)) {
      if (seg[0] === "M") ctx.moveTo(seg[1], seg[2]);
      else if (seg[0] === "L") ctx.lineTo(seg[1], seg[2]);
      else if (seg[0] === "C") ctx.bezierCurveTo(seg[1], seg[2], seg[3], seg[4], seg[5], seg[6]);
      else ctx.closePath();
    }

    if (a.gradient) {
      const axis = gradientAxis(box, a.gradient.angle);
      const grad = ctx.createLinearGradient(axis.x1, axis.y1, axis.x2, axis.y2);
      grad.addColorStop(0, a.gradient.from);
      grad.addColorStop(1, a.gradient.to);
      ctx.fillStyle = grad;
      ctx.fill();
    } else if (a.fill) {
      ctx.fillStyle = a.fill;
      ctx.fill();
    }
    if (a.stroke && a.strokeWidth > 0) {
      ctx.strokeStyle = a.stroke;
      ctx.lineWidth = a.strokeWidth * scale;
      ctx.stroke();
    }
  } else if (a.type === "ellipse") {
    ctx.globalAlpha = a.opacity === undefined ? 1 : a.opacity;
    ctx.beginPath();
    ctx.ellipse(
      (a.x + a.width / 2) * scale,
      (a.y + a.height / 2) * scale,
      Math.abs(a.width / 2) * scale,
      Math.abs(a.height / 2) * scale,
      0,
      0,
      Math.PI * 2
    );
    if (a.fill) {
      ctx.fillStyle = a.fill;
      ctx.fill();
    }
    if (a.stroke && a.strokeWidth > 0) {
      ctx.strokeStyle = a.stroke;
      ctx.lineWidth = a.strokeWidth * scale;
      ctx.stroke();
    }
  } else if (a.type === "line") {
    ctx.strokeStyle = a.stroke;
    ctx.lineWidth = Math.max(0.5, a.strokeWidth) * scale;
    ctx.beginPath();
    ctx.moveTo(a.x1 * scale, a.y1 * scale);
    ctx.lineTo(a.x2 * scale, a.y2 * scale);
    ctx.stroke();
    if (a.arrow) {
      const head = arrowHead(a);
      ctx.beginPath();
      ctx.moveTo(head[0][0] * scale, head[0][1] * scale);
      ctx.lineTo(head[1][0] * scale, head[1][1] * scale);
      ctx.lineTo(head[2][0] * scale, head[2][1] * scale);
      ctx.closePath();
      ctx.fillStyle = a.stroke;
      ctx.fill();
    }
  } else if (a.type === "ink") {
    ctx.strokeStyle = a.stroke;
    ctx.lineWidth = Math.max(0.5, a.strokeWidth) * scale;
    ctx.globalAlpha = a.opacity === undefined ? 1 : a.opacity;
    ctx.beginPath();
    a.points.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(p[0] * scale, p[1] * scale);
      else ctx.lineTo(p[0] * scale, p[1] * scale);
    });
    if (a.points.length === 1) ctx.lineTo(a.points[0][0] * scale + 0.1, a.points[0][1] * scale);
    ctx.stroke();
  } else if (a.type === "text") {
    ctx.fillStyle = a.color;
    ctx.font = fontShorthand(a, scale);
    ctx.textBaseline = "alphabetic";
    const lines = String(a.text || "").split("\n");
    lines.forEach(function (line, i) {
      ctx.fillText(line, a.x * scale, (a.y + a.size * TEXT_ASCENT + i * a.size * TEXT_LINE) * scale);
    });
  } else if (a.type === "image") {
    const img = images && images.get(a.id);
    if (img) ctx.drawImage(img, a.x * scale, a.y * scale, a.width * scale, a.height * scale);
    else {
      ctx.strokeStyle = "#8a8a99";
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(a.x * scale, a.y * scale, a.width * scale, a.height * scale);
    }
  }

  ctx.restore();
}

export function arrowHead(a) {
  const angle = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
  const size = Math.max(6, (a.strokeWidth || 1) * 3.5);
  return [
    [a.x2, a.y2],
    [a.x2 - size * Math.cos(angle - Math.PI / 7), a.y2 - size * Math.sin(angle - Math.PI / 7)],
    [a.x2 - size * Math.cos(angle + Math.PI / 7), a.y2 - size * Math.sin(angle + Math.PI / 7)],
  ];
}

/** Decoded <img> elements for image annotations, cached by annotation id. */
const imageCache = new Map();

export function imageCacheMap() {
  return imageCache;
}

export function whenImageReady(a) {
  if (!a || a.type !== "image" || !a.src) return Promise.resolve(null);
  const existing = imageCache.get(a.id);
  if (existing && existing.complete) return Promise.resolve(existing);
  const img = existing || new Image();
  if (!existing) {
    img.src = a.src.dataUrl;
    imageCache.set(a.id, img);
  }
  return new Promise(function (resolve) {
    img.onload = function () {
      resolve(img);
    };
    img.onerror = function () {
      resolve(null);
    };
  });
}
