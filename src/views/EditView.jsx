/* The editor. Tools draw into the page's annotation list in display-space points,
   which export.js maps back into the page's own user space — so a box drawn on a
   rotated page lands square in the saved file. */
import React from "react";
import { Badge, Button, Checkbox, Dialog, Input, Radio, Select, Slider } from "../ds/baseplate.jsx";
import { useSession } from "../state/session.jsx";
import { useToast } from "../components/ToastHost.jsx";
import { PageSurface } from "../components/PageSurface.jsx";
import { Progress } from "../components/Progress.jsx";
import { Thumb } from "../components/Thumb.jsx";
import { displaySize } from "../lib/geometry.js";
import { REDACTION_DPI, buildFlattenedPages, pagesWithRedactions } from "../lib/flatten.js";
import { plural } from "../lib/util.js";
import { FontPicker } from "../components/FontPicker.jsx";
import { fontBytes, fontName, isGoogle } from "../lib/fonts.js";
import {
  HIGHLIGHT_PALETTE,
  PALETTE,
  TEXT_ASCENT,
  TEXT_LINE,
  bounds,
  familyCss,
  fitTo,
  hitTest,
  makeAnnot,
  measureText,
  translate,
  whenImageReady,
} from "../lib/annots.js";
import { clamp } from "../lib/util.js";

const TOOLS = [
  { id: "select", label: "Select" },
  { id: "text", label: "Text" },
  { id: "ink", label: "Pen" },
  { id: "highlight", label: "Highlight" },
  { id: "rect", label: "Box" },
  { id: "ellipse", label: "Ellipse" },
  { id: "line", label: "Line" },
  { id: "image", label: "Image" },
  { id: "redact", label: "Redact" },
];

const HANDLES = [
  ["nw", 0, 0],
  ["ne", 1, 0],
  ["se", 1, 1],
  ["sw", 0, 1],
];

export function EditView() {
  const session = useSession();
  const toast = useToast();
  const pages = session.state.pages;
  const [pageIndex, setPageIndex] = React.useState(0);
  const [tool, setTool] = React.useState("select");
  const [style, setStyle] = React.useState({
    color: PALETTE[0],
    highlight: HIGHLIGHT_PALETTE[0],
    strokeWidth: 2,
    size: 14,
    family: "helvetica",
    bold: false,
    italic: false,
    opacity: 1,
    arrow: false,
    /* box fill: none | solid | gradient */
    fillMode: "none",
    fill: PALETTE[2],
    gradient: { from: "#1f6feb", to: "#0f9d58", angle: 0 },
    radius: 0,
  });
  const [selectedId, setSelectedId] = React.useState(null);
  const [editingId, setEditingId] = React.useState(null);
  const [preview, setPreview] = React.useState(null);
  const [burnOpen, setBurnOpen] = React.useState(false);
  const [burnDpi, setBurnDpi] = React.useState("200");
  const [burning, setBurning] = React.useState(null);
  const [boxWidth, setBoxWidth] = React.useState(900);
  const stageRef = React.useRef(null);
  const layerRef = React.useRef(null);
  const dragRef = React.useRef(null);
  const imageInput = React.useRef(null);

  const page = pages[Math.min(pageIndex, pages.length - 1)];
  const stored = session.annotsFor(page.id);
  const list = preview || stored;
  const meta = page.blank ? null : session.metaFor(page);
  const size = page.blank ? { width: page.width, height: page.height } : displaySize(meta, page.rotate);

  React.useEffect(function () {
    const el = stageRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(function (entries) {
      setBoxWidth(entries[0].contentRect.width);
    });
    ro.observe(el);
    setBoxWidth(el.clientWidth);
    return function () {
      ro.disconnect();
    };
  }, []);

  const scale = clamp(Math.min((boxWidth - 64) / size.width, 2.5), 0.15, 4);
  const selected = list.find(function (a) {
    return a.id === selectedId;
  });

  React.useEffect(
    function () {
      setSelectedId(null);
      setEditingId(null);
      setPreview(null);
    },
    [page.id]
  );

  React.useEffect(
    function () {
      function onKey(e) {
        if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
        if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
          e.preventDefault();
          commit(
            list.filter(function (a) {
              return a.id !== selectedId;
            })
          );
          setSelectedId(null);
        }
        if (e.key === "Escape") {
          setSelectedId(null);
          setEditingId(null);
        }
      }
      window.addEventListener("keydown", onKey);
      return function () {
        window.removeEventListener("keydown", onKey);
      };
    },
    [selectedId, list]
  );

  function commit(next) {
    setPreview(null);
    session.setAnnots(page.id, next);
  }

  function pointOf(e) {
    const rect = layerRef.current.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) / scale, 0, size.width),
      y: clamp((e.clientY - rect.top) / scale, 0, size.height),
    };
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;

    /* A text box is open: this click only dismisses it. Let the default focus
       change happen so the textarea blurs and commits what was typed — the click
       does not also start a new object. */
    if (editingId) return;

    /* Without this the browser's own focus handling for mousedown fires after
       React has mounted the text editor, moves focus off it, and the resulting
       blur throws the brand-new (still empty) text box away. */
    e.preventDefault();

    layerRef.current.setPointerCapture(e.pointerId);
    const p = pointOf(e);

    if (tool === "select") {
      /* a handle on the selected annotation wins over anything under the cursor */
      if (selected) {
        const b = bounds(selected);
        for (const [name, hx, hy] of HANDLES) {
          const px = b.x + b.width * hx;
          const py = b.y + b.height * hy;
          if (Math.abs(p.x - px) * scale < 7 && Math.abs(p.y - py) * scale < 7) {
            dragRef.current = { kind: "resize", handle: name, start: p, origin: selected, box: b };
            return;
          }
        }
      }
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (hitTest(list[i], p.x, p.y, 5 / scale)) {
          setSelectedId(list[i].id);
          dragRef.current = { kind: "move", start: p, origin: list[i] };
          return;
        }
      }
      setSelectedId(null);
      setEditingId(null);
      return;
    }

    if (tool === "image") {
      imageInput.current.click();
      return;
    }

    if (tool === "text") {
      const annot = makeAnnot("text", {
        x: p.x,
        y: p.y,
        size: style.size,
        color: style.color,
        family: style.family,
        bold: style.bold,
        italic: style.italic,
        text: "",
      });
      commit(list.concat([annot]));
      setSelectedId(annot.id);
      setEditingId(annot.id);
      return;
    }

    let annot;
    if (tool === "ink") {
      annot = makeAnnot("ink", { points: [[p.x, p.y]], stroke: style.color, strokeWidth: style.strokeWidth, opacity: style.opacity });
    } else if (tool === "line") {
      annot = makeAnnot("line", { x1: p.x, y1: p.y, x2: p.x, y2: p.y, stroke: style.color, strokeWidth: style.strokeWidth, arrow: style.arrow });
    } else if (tool === "highlight") {
      annot = makeAnnot("highlight", { x: p.x, y: p.y, width: 0, height: 0, color: style.highlight, opacity: 1 });
    } else if (tool === "redact") {
      annot = makeAnnot("redact", { x: p.x, y: p.y, width: 0, height: 0 });
    } else {
      annot = makeAnnot(tool, {
        x: p.x,
        y: p.y,
        width: 0,
        height: 0,
        stroke: style.color,
        strokeWidth: style.strokeWidth,
        opacity: style.opacity,
        fill: style.fillMode === "solid" ? style.fill : null,
        gradient: tool === "rect" && style.fillMode === "gradient" ? Object.assign({}, style.gradient) : null,
        radius: tool === "rect" ? style.radius : 0,
      });
    }

    dragRef.current = { kind: "draw", start: p, annot: annot };
    setPreview(list.concat([annot]));
    setSelectedId(annot.id);
  }

  function onPointerMove(e) {
    const drag = dragRef.current;
    if (!drag) return;
    const p = pointOf(e);

    if (drag.kind === "move") {
      const moved = translate(drag.origin, p.x - drag.start.x, p.y - drag.start.y);
      setPreview(
        list.map(function (a) {
          return a.id === moved.id ? moved : a;
        })
      );
      return;
    }

    if (drag.kind === "resize") {
      const b = drag.box;
      let x = b.x;
      let y = b.y;
      let w = b.width;
      let h = b.height;
      const dx = p.x - drag.start.x;
      const dy = p.y - drag.start.y;
      if (drag.handle === "nw") {
        x += dx;
        y += dy;
        w -= dx;
        h -= dy;
      } else if (drag.handle === "ne") {
        y += dy;
        w += dx;
        h -= dy;
      } else if (drag.handle === "se") {
        w += dx;
        h += dy;
      } else {
        x += dx;
        w -= dx;
        h += dy;
      }
      const box = { x: Math.min(x, x + w), y: Math.min(y, y + h), width: Math.abs(w), height: Math.abs(h) };
      const resized = fitTo(drag.origin, box);
      setPreview(
        list.map(function (a) {
          return a.id === resized.id ? resized : a;
        })
      );
      return;
    }

    /* drawing */
    const a = drag.annot;
    let next;
    if (a.type === "ink") {
      const points = a.points.concat([[p.x, p.y]]);
      next = Object.assign({}, a, { points: points });
    } else if (a.type === "line") {
      next = Object.assign({}, a, { x2: p.x, y2: p.y });
    } else {
      next = Object.assign({}, a, {
        x: Math.min(drag.start.x, p.x),
        y: Math.min(drag.start.y, p.y),
        width: Math.abs(p.x - drag.start.x),
        height: Math.abs(p.y - drag.start.y),
      });
    }
    dragRef.current = Object.assign({}, drag, { annot: next });
    setPreview(
      list.map(function (x2) {
        return x2.id === next.id ? next : x2;
      })
    );
  }

  function onPointerUp(e) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    try {
      layerRef.current.releasePointerCapture(e.pointerId);
    } catch (err) {
      /* pointer already released */
    }

    const current = preview || list;
    if (drag.kind === "draw") {
      const a = current.find(function (x) {
        return x.id === drag.annot.id;
      });
      const b = a ? bounds(a) : null;
      const tooSmall = a && a.type !== "ink" && b.width * scale < 4 && b.height * scale < 4;
      if (!a || tooSmall) {
        setPreview(null);
        setSelectedId(null);
        return;
      }
    }
    commit(current);
  }

  async function addImage(file) {
    if (!file) return;
    const format = /jpe?g$/i.test(file.type) || /\.jpe?g$/i.test(file.name) ? "jpg" : "png";
    const dataUrl = await new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        resolve(reader.result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const probe = new Image();
    probe.src = dataUrl;
    await new Promise(function (resolve) {
      probe.onload = resolve;
      probe.onerror = resolve;
    });

    const natural = { w: probe.naturalWidth || 200, h: probe.naturalHeight || 200 };
    const targetW = Math.min(size.width * 0.5, natural.w);
    const targetH = (natural.h / natural.w) * targetW;
    const annot = makeAnnot("image", {
      x: (size.width - targetW) / 2,
      y: (size.height - targetH) / 2,
      width: targetW,
      height: targetH,
      opacity: 1,
      src: { dataUrl: dataUrl, format: format },
    });
    await whenImageReady(annot);
    commit(list.concat([annot]));
    setSelectedId(annot.id);
    setTool("select");
  }

  /* Type size lives in two controls — a slider for the common range and a box for
     everything above it — so both read and write one value. */
  const textSize = selected && selected.type === "text" ? selected.size : style.size;
  function setTextSize(v) {
    setStyle(Object.assign({}, style, { size: v }));
    if (selected && selected.type === "text") updateSelected({ size: v });
  }

  function updateSelected(patch) {
    if (!selected) return;
    commit(
      list.map(function (a) {
        return a.id === selected.id ? Object.assign({}, a, patch) : a;
      })
    );
  }

  const redactedPages = pagesWithRedactions(session, pages);

  async function applyRedactions() {
    setBurning(0);
    try {
      const built = await buildFlattenedPages(session, redactedPages, { dpi: Number(burnDpi), onProgress: setBurning });
      await session.applyFlattened(built);
      setBurnOpen(false);
      setSelectedId(null);
      toast(
        "Redactions applied",
        plural(built.length, "page", "pages") + " flattened. The text under the boxes is gone from the file.",
        "success"
      );
    } catch (err) {
      toast("Could not apply redactions", err && err.message ? err.message : "The pages could not be flattened.", "danger");
    } finally {
      setBurning(null);
    }
  }

  function reorder(direction) {
    if (!selected) return;
    const rest = list.filter(function (a) {
      return a.id !== selected.id;
    });
    commit(direction === "front" ? rest.concat([selected]) : [selected].concat(rest));
  }

  const editing = list.find(function (a) {
    return a.id === editingId;
  });
  const showStroke = ["ink", "line", "rect", "ellipse"].indexOf(tool) !== -1 || (selected && ["ink", "line", "rect", "ellipse"].indexOf(selected.type) !== -1);
  const showText = tool === "text" || (selected && selected.type === "text");
  const customFace = isGoogle(selected && selected.type === "text" ? selected.family : style.family);

  /* Box and ellipse share the fill controls; only the box gets corners and a
     gradient. Values read from the selected object when there is one, and from
     the tool defaults otherwise — so setting up a style before drawing works. */
  const shapeTarget = selected && (selected.type === "rect" || selected.type === "ellipse") ? selected : null;
  const isRect = tool === "rect" || (selected && selected.type === "rect");
  const boxLike = ["rect", "ellipse"].indexOf(tool) !== -1 || Boolean(shapeTarget);

  function rectProp(key, fallback) {
    return shapeTarget ? shapeTarget[key] : fallback;
  }

  const gradient = (shapeTarget && shapeTarget.gradient) || style.gradient;
  const fillMode = shapeTarget ? (shapeTarget.gradient ? "gradient" : shapeTarget.fill ? "solid" : "none") : style.fillMode;

  function setFillMode(mode) {
    setStyle(Object.assign({}, style, { fillMode: mode }));
    if (!shapeTarget) return;
    if (mode === "none") updateSelected({ fill: null, gradient: null });
    else if (mode === "solid") updateSelected({ fill: style.fill, gradient: null });
    else updateSelected({ fill: null, gradient: Object.assign({}, style.gradient) });
  }

  function setGradient(patch) {
    const next = Object.assign({}, gradient, patch);
    setStyle(Object.assign({}, style, { gradient: next }));
    if (shapeTarget && shapeTarget.gradient) updateSelected({ gradient: next });
  }

  return (
    <>
      <div className="toolbar">
        {TOOLS.map(function (t) {
          return (
            <button
              key={t.id}
              type="button"
              className={tool === t.id ? "tool is-on" : "tool"}
              onClick={function () {
                setTool(t.id);
                if (t.id !== "select") setSelectedId(null);
              }}
            >
              {t.label}
            </button>
          );
        })}
        <div className="toolbar__gap" />
        {redactedPages.length ? (
          <Button
            variant="danger"
            size="sm"
            onClick={function () {
              setBurnOpen(true);
            }}
          >
            Apply redactions ({redactedPages.length})
          </Button>
        ) : null}
        <Badge variant="neutral" mono>
          page {pages.indexOf(page) + 1}
        </Badge>
        <Badge variant={list.length ? "accent" : "neutral"} mono>
          {list.length} on this page
        </Badge>
        <Button
          size="sm"
          variant="ghost"
          disabled={!stored.length}
          onClick={function () {
            commit([]);
            setSelectedId(null);
          }}
        >
          Clear page
        </Button>
      </div>

      <div className="view__split">
        <div className="pane pane--left">
          <span className="bp-eyebrow">Pages</span>
          <div className="thumb__strip">
            {pages.map(function (p, i) {
              return (
                <div
                  key={p.id}
                  className={p.id === page.id ? "thumb is-selected" : "thumb"}
                  onClick={function () {
                    setPageIndex(i);
                  }}
                >
                  <Thumb page={p} maxWidth={150} />
                  <div className="thumb__foot">
                    <span>{i + 1}</span>
                    <span>{session.annotsFor(p.id).length || ""}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="stage" ref={stageRef} style={{ alignItems: "center" }}>
          <PageSurface page={page} scale={scale} annots={list}>
            <div
              ref={layerRef}
              className={tool === "select" ? "edit-layer is-select" : "edit-layer"}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onContextMenu={function (e) {
                /* right-click drops back to the arrow, the way drawing tools do */
                e.preventDefault();
                dragRef.current = null;
                setPreview(null);
                setEditingId(null);
                setTool("select");
              }}
            >
              {selected && !editing ? <SelectionBox annot={selected} scale={scale} /> : null}
              {editing ? (
                <TextEditor
                  annot={editing}
                  scale={scale}
                  onChange={function (text) {
                    setPreview(
                      list.map(function (a) {
                        return a.id === editing.id ? Object.assign({}, a, { text: text }) : a;
                      })
                    );
                  }}
                  onDone={function (text) {
                    const cleaned = list
                      .map(function (a) {
                        return a.id === editing.id ? Object.assign({}, a, { text: text }) : a;
                      })
                      .filter(function (a) {
                        return a.type !== "text" || String(a.text).trim();
                      });
                    commit(cleaned);
                    setEditingId(null);
                  }}
                />
              ) : null}
            </div>
          </PageSurface>
        </div>

        <div className="pane">
          <div className="stack stack--tight">
            <span className="bp-eyebrow">{boxLike ? "Stroke" : "Style"}</span>
            {tool === "highlight" ? (
              <Swatches
                values={HIGHLIGHT_PALETTE}
                value={selected && selected.type === "highlight" ? selected.color : style.highlight}
                onPick={function (c) {
                  setStyle(Object.assign({}, style, { highlight: c }));
                  if (selected && selected.type === "highlight") updateSelected({ color: c });
                }}
              />
            ) : (
              <Swatches
                values={PALETTE}
                value={selected ? selected.color || selected.stroke : style.color}
                onPick={function (c) {
                  setStyle(Object.assign({}, style, { color: c }));
                  if (selected) updateSelected(selected.type === "text" ? { color: c } : { stroke: c });
                }}
              />
            )}
          </div>

          {showStroke ? (
            <Slider
              label="Line width"
              min={0.5}
              max={12}
              step={0.5}
              value={selected && selected.strokeWidth !== undefined ? selected.strokeWidth : style.strokeWidth}
              format={function (v) {
                return v + " pt";
              }}
              onChange={function (v) {
                setStyle(Object.assign({}, style, { strokeWidth: v }));
                if (selected) updateSelected({ strokeWidth: v });
              }}
            />
          ) : null}

          {boxLike ? (
            <div className="stack">
              {isRect ? (
                <Slider
                  label="Corner radius"
                  min={0}
                  max={60}
                  step={1}
                  value={rectProp("radius", style.radius) || 0}
                  format={function (v) {
                    return v ? v + " pt" : "square";
                  }}
                  onChange={function (v) {
                    setStyle(Object.assign({}, style, { radius: v }));
                    if (selected && selected.type === "rect") updateSelected({ radius: v });
                  }}
                />
              ) : null}

              <Select
                label="Fill"
                value={fillMode}
                options={
                  isRect
                    ? [
                        { value: "none", label: "None" },
                        { value: "solid", label: "Solid colour" },
                        { value: "gradient", label: "Gradient" },
                      ]
                    : [
                        { value: "none", label: "None" },
                        { value: "solid", label: "Solid colour" },
                      ]
                }
                onChange={setFillMode}
              />

              {fillMode === "solid" ? (
                <div className="stack stack--tight">
                  <span className="bp-label">Fill colour</span>
                  <Swatches
                    values={PALETTE}
                    value={rectProp("fill", style.fill) || style.fill}
                    onPick={function (c) {
                      setStyle(Object.assign({}, style, { fill: c }));
                      if (selected && boxLike) updateSelected({ fill: c, gradient: null });
                    }}
                  />
                </div>
              ) : null}

              {fillMode === "gradient" && isRect ? (
                <div className="stack stack--tight">
                  <span className="bp-label">Gradient</span>
                  <div className="bp-row">
                    <GradientChip
                      value={gradient.from}
                      onPick={function (c) {
                        setGradient({ from: c });
                      }}
                    />
                    <GradientChip
                      value={gradient.to}
                      onPick={function (c) {
                        setGradient({ to: c });
                      }}
                    />
                    <span
                      className="swatch"
                      style={{
                        flex: 1,
                        background: "linear-gradient(" + (gradient.angle + 90) + "deg, " + gradient.from + ", " + gradient.to + ")",
                        cursor: "default",
                      }}
                    />
                  </div>
                  <Slider
                    label="Angle"
                    min={0}
                    max={350}
                    step={10}
                    value={gradient.angle}
                    format={function (v) {
                      return v + "°";
                    }}
                    onChange={function (v) {
                      setGradient({ angle: v });
                    }}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {tool === "line" || (selected && selected.type === "line") ? (
            <Checkbox
              label="Arrow head"
              checked={selected && selected.type === "line" ? Boolean(selected.arrow) : style.arrow}
              onChange={function (v) {
                setStyle(Object.assign({}, style, { arrow: v }));
                if (selected && selected.type === "line") updateSelected({ arrow: v });
              }}
            />
          ) : null}

          {showText ? (
            <div className="stack">
              <FontPicker
                label="Typeface"
                value={selected && selected.type === "text" ? selected.family : style.family}
                onChange={function (v) {
                  setStyle(Object.assign({}, style, { family: v }));
                  if (selected && selected.type === "text") updateSelected({ family: v });
                  /* pull the file down now so saving does not stall on it, and so
                     a network problem is reported while the user is still here */
                  if (isGoogle(v)) {
                    fontBytes(v).catch(function (err) {
                      toast("Could not download " + fontName(v), err.message + " Text in this face will be saved in Helvetica.", "warning");
                    });
                  }
                }}
              />
              <div className="stack stack--tight">
                <Slider
                  label="Type size"
                  min={6}
                  max={72}
                  step={1}
                  value={clamp(textSize, 6, 72)}
                  format={function () {
                    return textSize + " pt";
                  }}
                  onChange={setTextSize}
                />
                <div className="bp-row bp-row--nowrap">
                  <div style={{ width: 96 }}>
                    <Input
                      type="number"
                      min="1"
                      max="1600"
                      step="1"
                      aria-label="Type size in points"
                      value={String(textSize)}
                      onChange={function (e) {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) setTextSize(clamp(v, 1, 1600));
                      }}
                    />
                  </div>
                  <span className="bp-hint">Points. The slider stops at 72; type anything up to 1600 here.</span>
                </div>
              </div>
              <div className="bp-row">
                <Checkbox
                  label="Bold"
                  disabled={customFace}
                  checked={selected && selected.type === "text" ? Boolean(selected.bold) : style.bold}
                  onChange={function (v) {
                    setStyle(Object.assign({}, style, { bold: v }));
                    if (selected && selected.type === "text") updateSelected({ bold: v });
                  }}
                />
                <Checkbox
                  label="Italic"
                  disabled={customFace}
                  checked={selected && selected.type === "text" ? Boolean(selected.italic) : style.italic}
                  onChange={function (v) {
                    setStyle(Object.assign({}, style, { italic: v }));
                    if (selected && selected.type === "text") updateSelected({ italic: v });
                  }}
                />
              </div>
              <span className="bp-hint">
                {customFace
                  ? "Each Google face ships as one weight, so bold and italic are off for them. The standard three carry all four styles."
                  : "The standard typefaces cover Latin text. Characters outside that set are replaced with a question mark when the file is written — pick a Google face for anything else."}
              </span>
            </div>
          ) : null}

          {tool === "redact" ? (
            <span className="bp-hint">
              A redaction box paints solid black over the page, but the text underneath stays in the file until it is burnt in. Draw the boxes, then
              press <strong>Apply redactions</strong> in the toolbar to flatten those pages and remove what is under them.
            </span>
          ) : null}

          {selected ? (
            <div className="stack stack--tight">
              <span className="bp-eyebrow">Selected</span>
              <div className="bp-row">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={function () {
                    reorder("front");
                  }}
                >
                  Bring to front
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={function () {
                    reorder("back");
                  }}
                >
                  Send to back
                </Button>
              </div>
              <div className="bp-row">
                {selected.type === "text" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={function () {
                      setEditingId(selected.id);
                    }}
                  >
                    Edit text
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={function () {
                    commit(
                      list.filter(function (a) {
                        return a.id !== selected.id;
                      })
                    );
                    setSelectedId(null);
                  }}
                >
                  Delete
                </Button>
              </div>
            </div>
          ) : (
            <span className="bp-hint">
              Draw on the page, then switch to Select to move, resize or restyle. Delete removes the selected item.
            </span>
          )}
        </div>
      </div>

      <input
        ref={imageInput}
        type="file"
        accept="image/png,image/jpeg"
        style={{ display: "none" }}
        onChange={function (e) {
          addImage(e.target.files[0]);
          e.target.value = "";
        }}
      />

      <Dialog
        open={burnOpen}
        onClose={function () {
          if (burning === null) setBurnOpen(false);
        }}
        title="Apply redactions"
        width={440}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={burning !== null}
              onClick={function () {
                setBurnOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button variant="danger" disabled={burning !== null} onClick={applyRedactions}>
              {burning === null ? "Apply and flatten" : "Working"}
            </Button>
          </>
        }
      >
        <div className="stack">
          <span>
            {plural(redactedPages.length, "page", "pages")} will be replaced by an image of {redactedPages.length === 1 ? "itself" : "themselves"} with
            the black boxes burnt in. The text and graphics underneath are removed from the file, so nothing can be selected or recovered from those
            pages afterwards.
          </span>
          <span className="bp-hint">
            Everything else drawn on those pages is baked in at the same time. The pages lose their live text, so search and copy stop working on
            them. Undo reverses this while the document is still open.
          </span>
          <Radio
            label="Resolution"
            options={REDACTION_DPI.map(function (d) {
              return { value: d.value, label: d.label, description: d.hint };
            })}
            value={burnDpi}
            onChange={setBurnDpi}
            layout="row"
          />
          {burning !== null ? <Progress value={burning} label="Flattening pages" /> : null}
        </div>
      </Dialog>
    </>
  );
}

function Swatches({ values, value, onPick }) {
  const isPreset = values.indexOf(value) !== -1;
  return (
    <div className="swatches">
      {values.map(function (c) {
        return (
          <button
            key={c}
            type="button"
            className={c === value ? "swatch is-on" : "swatch"}
            style={{ background: c }}
            aria-label={c}
            onClick={function () {
              onPick(c);
            }}
          />
        );
      })}
      <label
        className={isPreset ? "swatch swatch--custom" : "swatch swatch--custom is-on"}
        style={{ background: isPreset ? "var(--surface-sunken)" : value }}
        title="Custom colour"
      >
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value || "") ? value : "#000000"}
          onChange={function (e) {
            onPick(e.target.value);
          }}
        />
      </label>
    </div>
  );
}

function GradientChip({ value, onPick }) {
  return (
    <label className="swatch swatch--custom is-on" style={{ background: value }} title="Gradient colour">
      <input
        type="color"
        value={value}
        onChange={function (e) {
          onPick(e.target.value);
        }}
      />
    </label>
  );
}

function SelectionBox({ annot, scale }) {
  const b = bounds(annot);
  return (
    <>
      <div
        className="edit-box"
        style={{ left: b.x * scale, top: b.y * scale, width: Math.max(2, b.width * scale), height: Math.max(2, b.height * scale) }}
      />
      {HANDLES.map(function ([name, hx, hy]) {
        return (
          <div
            key={name}
            className="edit-handle"
            style={{ left: (b.x + b.width * hx) * scale, top: (b.y + b.height * hy) * scale }}
          />
        );
      })}
    </>
  );
}

function TextEditor({ annot, scale, onChange, onDone }) {
  const ref = React.useRef(null);
  const [value, setValue] = React.useState(annot.text || "");

  React.useEffect(function () {
    if (ref.current) {
      ref.current.focus();
      ref.current.select();
    }
  }, []);

  const lines = value.split("\n");
  const width = Math.max(60, measureText(lines.length ? lines : [" "], annot) + annot.size) * scale;
  const height = Math.max(1, lines.length) * annot.size * TEXT_LINE * scale;

  return (
    <textarea
      ref={ref}
      className="edit-text"
      value={value}
      spellCheck={false}
      style={{
        left: annot.x * scale,
        top: annot.y * scale,
        width: width,
        height: height,
        font: (annot.italic ? "italic " : "") + (annot.bold ? "700 " : "") + annot.size * scale + "px " + familyCss(annot.family),
        color: annot.color,
        paddingTop: (annot.size * TEXT_ASCENT - annot.size * 0.78) * scale,
      }}
      onChange={function (e) {
        setValue(e.target.value);
        onChange(e.target.value);
      }}
      onBlur={function () {
        onDone(value);
      }}
      onKeyDown={function (e) {
        if (e.key === "Escape") {
          e.preventDefault();
          onDone(value);
        }
        e.stopPropagation();
      }}
      onPointerDown={function (e) {
        e.stopPropagation();
      }}
    />
  );
}
