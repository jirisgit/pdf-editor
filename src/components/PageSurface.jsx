/* One page on screen: the rendered canvas, an optional selectable text layer, and
   two annotation overlays — highlights blend with the page underneath the way a
   real marker does, everything else paints normally on top. */
import React from "react";
import { TextLayer } from "pdfjs-dist";
import { useSession } from "../state/session.jsx";
import { displaySize, viewportFor } from "../lib/geometry.js";
import { renderInto, pixelRatio } from "../lib/render.js";
import { paintAnnots, imageCacheMap, whenImageReady } from "../lib/annots.js";

export function PageSurface({ page, scale, showText, showNumber, pageNumber, annots, children, onTextLayer, active }) {
  const session = useSession();
  const getPdfPage = session.getPdfPage;
  const meta = session.metaFor(page);
  const size = page.blank ? { width: page.width, height: page.height, rotation: 0 } : displaySize(meta, page.rotate);

  const wrapRef = React.useRef(null);
  const canvasRef = React.useRef(null);
  const textRef = React.useRef(null);
  const blendRef = React.useRef(null);
  const inkRef = React.useRef(null);
  const taskRef = React.useRef(null);
  const layerRef = React.useRef(null);

  const [rendered, setRendered] = React.useState(false);
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);

  /* Held in a ref so a new callback identity (the find bar rebuilds one on every
     keystroke) cannot restart the page render. */
  const textLayerCb = React.useRef(onTextLayer);
  textLayerCb.current = onTextLayer;

  /* page content */
  React.useEffect(
    function () {
      let cancelled = false;
      setRendered(false);

      async function run() {
        if (page.blank) {
          const canvas = canvasRef.current;
          if (!canvas) return;
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          canvas.style.width = width + "px";
          canvas.style.height = height + "px";
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          if (!cancelled) setRendered(true);
          return;
        }

        const pdfPage = await getPdfPage(page.srcId, page.index);
        if (cancelled || !canvasRef.current) return;
        const viewport = viewportFor(pdfPage, meta, page.rotate, scale);

        if (taskRef.current) {
          taskRef.current.cancel();
          taskRef.current = null;
        }
        const task = renderInto(canvasRef.current, pdfPage, viewport, pixelRatio());
        taskRef.current = task;
        try {
          await task.promise;
        } catch (err) {
          if (err && err.name === "RenderingCancelledException") return;
          throw err;
        }
        if (cancelled) return;
        setRendered(true);

        if (showText && textRef.current) {
          if (layerRef.current) {
            layerRef.current.cancel();
            layerRef.current = null;
          }
          textRef.current.replaceChildren();
          textRef.current.style.setProperty("--scale-factor", String(scale));
          const source = await pdfPage.getTextContent();
          if (cancelled) return;
          const layer = new TextLayer({ textContentSource: source, container: textRef.current, viewport: viewport });
          layerRef.current = layer;
          try {
            await layer.render();
          } catch (err) {
            return;
          }
          if (!cancelled && textLayerCb.current) textLayerCb.current(textRef.current, layer);
        }
      }

      run().catch(function (err) {
        if (!cancelled) console.error("Page render failed", err);
      });

      return function () {
        cancelled = true;
        if (taskRef.current) {
          taskRef.current.cancel();
          taskRef.current = null;
        }
        if (layerRef.current) {
          layerRef.current.cancel();
          layerRef.current = null;
        }
      };
    },
    [page.id, page.srcId, page.index, page.rotate, page.blank, scale, showText, meta, getPdfPage, width, height]
  );

  /* annotations */
  React.useEffect(
    function () {
      let cancelled = false;
      const list = annots || [];

      async function paint() {
        for (const a of list) if (a.type === "image") await whenImageReady(a);
        if (cancelled) return;
        const ratio = pixelRatio();
        const pairs = [
          [
            blendRef.current,
            list.filter(function (a) {
              return a.type === "highlight";
            }),
          ],
          [
            inkRef.current,
            list.filter(function (a) {
              return a.type !== "highlight";
            }),
          ],
        ];
        for (const [canvas, subset] of pairs) {
          if (!canvas) continue;
          canvas.width = Math.max(1, Math.round(width * ratio));
          canvas.height = Math.max(1, Math.round(height * ratio));
          canvas.style.width = width + "px";
          canvas.style.height = height + "px";
          const ctx = canvas.getContext("2d");
          ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
          ctx.clearRect(0, 0, width, height);
          paintAnnots(ctx, subset, scale, imageCacheMap());
        }
      }

      paint();
      return function () {
        cancelled = true;
      };
    },
    [annots, scale, width, height]
  );

  return (
    <div
      ref={wrapRef}
      className="page-shell"
      style={{ width: width, height: height, outline: active ? "2px solid var(--accent)" : undefined, outlineOffset: active ? "-1px" : undefined }}
      data-page-id={page.id}
    >
      {/* dimensions are owned by the render effect, not by React */}
      <canvas ref={canvasRef} />
      {showText ? <div className="textLayer" ref={textRef} /> : null}
      <canvas ref={blendRef} style={{ position: "absolute", inset: 0, mixBlendMode: "multiply", pointerEvents: "none", zIndex: 1 }} />
      <canvas ref={inkRef} style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 1 }} />
      {!rendered ? (
        <div className="page-shell__skeleton" style={{ position: "absolute", inset: 0 }}>
          rendering
        </div>
      ) : null}
      {showNumber ? <div className="page-shell__num">{pageNumber}</div> : null}
      {children}
    </div>
  );
}
