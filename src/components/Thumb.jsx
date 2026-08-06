/* Page thumbnails. Rendering is deferred until the tile scrolls into view, capped
   at two pages at a time so a 600-page file does not lock the main thread, and
   cached by page and rotation. */
import React from "react";
import { useSession } from "../state/session.jsx";
import { displaySize } from "../lib/geometry.js";
import { renderToCanvas } from "../lib/render.js";

const cache = new Map();
const CACHE_LIMIT = 300;

let active = 0;
const waiting = [];

function schedule(job) {
  return new Promise(function (resolve, reject) {
    waiting.push({ job: job, resolve: resolve, reject: reject });
    pump();
  });
}

function pump() {
  if (active >= 2 || !waiting.length) return;
  const next = waiting.shift();
  active += 1;
  next
    .job()
    .then(next.resolve, next.reject)
    .finally(function () {
      active -= 1;
      pump();
    });
}

export function useInView(ref, rootMargin) {
  const [seen, setSeen] = React.useState(false);
  React.useEffect(
    function () {
      const el = ref.current;
      if (!el || seen) return undefined;
      const io = new IntersectionObserver(
        function (entries) {
          if (entries.some(function (e) {
            return e.isIntersecting;
          })) {
            setSeen(true);
            io.disconnect();
          }
        },
        { rootMargin: rootMargin || "300px" }
      );
      io.observe(el);
      return function () {
        io.disconnect();
      };
    },
    [ref, seen, rootMargin]
  );
  return seen;
}

export function Thumb({ page, maxWidth }) {
  const session = useSession();
  const getPdfPage = session.getPdfPage;
  const metaFor = session.metaFor;
  const ref = React.useRef(null);
  const inView = useInView(ref);
  const key = page.blank ? "blank:" + Math.round(page.width) + "x" + Math.round(page.height) : page.srcId + ":" + page.index + ":" + page.rotate + ":" + maxWidth;
  const [url, setUrl] = React.useState(function () {
    return cache.get(key) || null;
  });

  React.useEffect(
    function () {
      let cancelled = false;
      const hit = cache.get(key);
      if (hit) {
        setUrl(hit);
        return undefined;
      }
      setUrl(null);
      if (!inView) return undefined;

      if (page.blank) {
        const canvas = document.createElement("canvas");
        canvas.width = maxWidth;
        canvas.height = Math.round((maxWidth * page.height) / page.width);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/png");
        cache.set(key, data);
        setUrl(data);
        return undefined;
      }

      schedule(async function () {
        const meta = metaFor(page);
        if (!meta) return;
        const size = displaySize(meta, page.rotate);
        const scale = maxWidth / size.width;
        const pdfPage = await getPdfPage(page.srcId, page.index);
        const rendered = await renderToCanvas(pdfPage, meta, page.rotate, scale, 4e6);
        const data = rendered.canvas.toDataURL("image/jpeg", 0.72);
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
        cache.set(key, data);
        if (!cancelled) setUrl(data);
      }).catch(function (err) {
        if (!cancelled) console.error("Thumbnail failed", err);
      });

      return function () {
        cancelled = true;
      };
    },
    [key, inView, page, maxWidth, getPdfPage, metaFor]
  );

  const meta = page.blank ? null : metaFor(page);
  const size = page.blank ? { width: page.width, height: page.height } : meta ? displaySize(meta, page.rotate) : { width: 3, height: 4 };

  return (
    <div className="thumb__frame" ref={ref} style={{ aspectRatio: size.width + " / " + size.height }}>
      {url ? <img src={url} alt="" draggable={false} /> : null}
    </div>
  );
}
