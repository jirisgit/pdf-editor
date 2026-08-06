/* Reading view: continuous pages, real text selection, and a find bar that walks
   matches across the whole document. Pages mount when they come near the
   viewport and unmount when they leave, so page count does not bound memory. */
import React from "react";
import { Button, Select, Input, Switch, Badge } from "../ds/baseplate.jsx";
import { useSession } from "../state/session.jsx";
import { PageSurface } from "../components/PageSurface.jsx";
import { useInView } from "../components/Thumb.jsx";
import { displaySize } from "../lib/geometry.js";
import { pageText } from "../lib/extract-text.js";
import { clamp } from "../lib/util.js";

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export function ViewerView() {
  const session = useSession();
  const pages = session.state.pages;
  const stageRef = React.useRef(null);
  const [mode, setMode] = React.useState("fit-width");
  const [zoom, setZoom] = React.useState(1);
  const [boxWidth, setBoxWidth] = React.useState(900);
  const [current, setCurrent] = React.useState(1);
  const [showText, setShowText] = React.useState(true);
  const [query, setQuery] = React.useState("");
  const [matches, setMatches] = React.useState([]);
  const [matchIndex, setMatchIndex] = React.useState(0);
  const [searching, setSearching] = React.useState(false);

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

  const firstMeta = pages.length ? session.metaFor(pages[0]) : null;
  const firstSize = pages.length ? (pages[0].blank ? { width: pages[0].width, height: pages[0].height } : displaySize(firstMeta, pages[0].rotate)) : null;

  const scale = React.useMemo(
    function () {
      if (!firstSize) return 1;
      const pad = 48;
      if (mode === "fit-width") return clamp((boxWidth - pad) / firstSize.width, 0.1, 8);
      if (mode === "fit-page") {
        const h = (stageRef.current ? stageRef.current.clientHeight : 700) - pad;
        return clamp(Math.min((boxWidth - pad) / firstSize.width, h / firstSize.height), 0.1, 8);
      }
      return zoom;
    },
    [mode, zoom, boxWidth, firstSize]
  );

  /* which page is in the middle of the viewport */
  function onScroll() {
    const el = stageRef.current;
    if (!el) return;
    const mid = el.scrollTop + el.clientHeight / 2;
    const kids = el.querySelectorAll("[data-page-slot]");
    for (let i = 0; i < kids.length; i += 1) {
      const node = kids[i];
      if (node.offsetTop <= mid && node.offsetTop + node.offsetHeight >= mid) {
        setCurrent(i + 1);
        return;
      }
    }
  }

  function goToPage(n) {
    const el = stageRef.current;
    if (!el) return;
    const node = el.querySelectorAll("[data-page-slot]")[n - 1];
    if (node) el.scrollTo({ top: node.offsetTop - 12, behavior: "smooth" });
  }

  async function runSearch(text) {
    setQuery(text);
    if (!text || text.length < 2) {
      setMatches([]);
      setMatchIndex(0);
      return;
    }
    setSearching(true);
    const needle = text.toLowerCase();
    const found = [];
    for (let i = 0; i < pages.length; i += 1) {
      const wp = pages[i];
      if (wp.blank) continue;
      /* eslint-disable no-await-in-loop */
      const pdfPage = await session.getPdfPage(wp.srcId, wp.index);
      const result = await pageText(pdfPage);
      const hay = result.text.toLowerCase();
      let from = 0;
      for (;;) {
        const at = hay.indexOf(needle, from);
        if (at === -1) break;
        found.push({ page: i + 1, snippet: result.text.slice(Math.max(0, at - 32), at + needle.length + 32).replace(/\s+/g, " ") });
        from = at + needle.length;
        if (found.length > 500) break;
      }
      if (found.length > 500) break;
    }
    setMatches(found);
    setMatchIndex(0);
    setSearching(false);
    if (found.length) goToPage(found[0].page);
  }

  function step(delta) {
    if (!matches.length) return;
    const next = (matchIndex + delta + matches.length) % matches.length;
    setMatchIndex(next);
    goToPage(matches[next].page);
  }

  const activePage = matches.length ? matches[matchIndex].page : null;

  return (
    <>
      <div className="toolbar">
        <Button
          size="sm"
          variant="ghost"
          onClick={function () {
            setMode("zoom");
            setZoom(function (z) {
              const target = mode === "zoom" ? z : scale;
              return clamp(Number((target - 0.25).toFixed(2)), 0.25, 8);
            });
          }}
          aria-label="Zoom out"
        >
          −
        </Button>
        <span className="mono muted" style={{ minWidth: 44, textAlign: "center" }}>
          {Math.round(scale * 100)}%
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={function () {
            setMode("zoom");
            setZoom(function (z) {
              const target = mode === "zoom" ? z : scale;
              return clamp(Number((target + 0.25).toFixed(2)), 0.25, 8);
            });
          }}
          aria-label="Zoom in"
        >
          +
        </Button>

        <div style={{ width: 148 }}>
          <Select
            value={mode === "zoom" ? String(zoom) : mode}
            options={[{ value: "fit-width", label: "Fit width" }, { value: "fit-page", label: "Fit page" }].concat(
              ZOOMS.map(function (z) {
                return { value: String(z), label: Math.round(z * 100) + "%" };
              })
            )}
            onChange={function (value) {
              if (value === "fit-width" || value === "fit-page") setMode(value);
              else {
                setMode("zoom");
                setZoom(Number(value));
              }
            }}
          />
        </div>

        <div className="toolbar__div" />

        <div style={{ width: 74 }}>
          <Input
            value={String(current)}
            aria-label="Page number"
            onChange={function (e) {
              const n = parseInt(e.target.value, 10);
              setCurrent(Number.isNaN(n) ? 1 : n);
              if (!Number.isNaN(n) && n >= 1 && n <= pages.length) goToPage(n);
            }}
          />
        </div>
        <span className="mono muted">of {pages.length}</span>

        <div className="toolbar__gap" />

        <div style={{ width: 230 }}>
          <Input
            placeholder="Find in document"
            value={query}
            onChange={function (e) {
              runSearch(e.target.value);
            }}
          />
        </div>
        {query.length > 1 ? (
          <>
            <Badge variant={matches.length ? "accent" : "neutral"} mono>
              {searching ? "…" : matches.length ? matchIndex + 1 + "/" + matches.length : "0"}
            </Badge>
            <Button
              size="sm"
              variant="ghost"
              disabled={!matches.length}
              onClick={function () {
                step(-1);
              }}
            >
              Prev
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!matches.length}
              onClick={function () {
                step(1);
              }}
            >
              Next
            </Button>
          </>
        ) : null}

        <div className="toolbar__div" />
        <Switch size="sm" checked={showText} onChange={setShowText} description="Selectable text" />
      </div>

      <div className="stage" ref={stageRef} onScroll={onScroll}>
        {pages.map(function (page, i) {
          return (
            <LazyPage
              key={page.id}
              page={page}
              scale={scale}
              index={i}
              showText={showText}
              query={query}
              annots={session.annotsFor(page.id)}
              active={activePage === i + 1}
            />
          );
        })}
      </div>
    </>
  );
}

function LazyPage({ page, scale, index, showText, annots, query, active }) {
  const session = useSession();
  const ref = React.useRef(null);
  const inView = useInView(ref, "600px");
  const meta = page.blank ? null : session.metaFor(page);
  const size = page.blank ? { width: page.width, height: page.height } : displaySize(meta, page.rotate);
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);

  const onTextLayer = React.useCallback(
    function (container) {
      markMatches(container, query);
    },
    [query]
  );

  React.useEffect(
    function () {
      if (!showText || !ref.current) return;
      const layer = ref.current.querySelector(".textLayer");
      if (layer) markMatches(layer, query);
    },
    [query, showText, scale]
  );

  return (
    <div ref={ref} data-page-slot={index} style={{ width: width, height: height, flex: "none" }}>
      {inView ? (
        <PageSurface
          page={page}
          scale={scale}
          showText={showText}
          showNumber
          pageNumber={index + 1}
          annots={annots}
          onTextLayer={onTextLayer}
          active={active}
        />
      ) : (
        <div className="page-shell" style={{ width: width, height: height }}>
          <div className="page-shell__skeleton">{index + 1}</div>
        </div>
      )}
    </div>
  );
}

/** Wrap every occurrence of `query` in <mark>, including matches that straddle
 *  two of pdf.js's text spans. */
function markMatches(container, query) {
  if (!container) return;
  const spans = Array.from(container.querySelectorAll("span:not(.markedContent)"));
  for (const span of spans) {
    if (span.dataset.folioText !== undefined) span.textContent = span.dataset.folioText;
  }
  if (!query || query.length < 2) return;

  const pieces = [];
  let whole = "";
  for (const span of spans) {
    if (span.dataset.folioText === undefined) span.dataset.folioText = span.textContent;
    const text = span.dataset.folioText;
    pieces.push({ span: span, start: whole.length, end: whole.length + text.length, text: text });
    whole += text;
  }

  const needle = query.toLowerCase();
  const hay = whole.toLowerCase();
  const ranges = [];
  let from = 0;
  for (;;) {
    const at = hay.indexOf(needle, from);
    if (at === -1) break;
    ranges.push([at, at + needle.length]);
    from = at + needle.length;
  }
  if (!ranges.length) return;

  for (const piece of pieces) {
    const overlaps = ranges.filter(function (r) {
      return r[0] < piece.end && r[1] > piece.start;
    });
    if (!overlaps.length) continue;

    const frag = document.createDocumentFragment();
    let cursor = 0;
    for (const [rs, re] of overlaps) {
      const localStart = Math.max(0, rs - piece.start);
      const localEnd = Math.min(piece.text.length, re - piece.start);
      if (localStart > cursor) frag.append(piece.text.slice(cursor, localStart));
      const mark = document.createElement("mark");
      mark.textContent = piece.text.slice(localStart, localEnd);
      frag.append(mark);
      cursor = localEnd;
    }
    if (cursor < piece.text.length) frag.append(piece.text.slice(cursor));
    piece.span.replaceChildren(frag);
  }
}
