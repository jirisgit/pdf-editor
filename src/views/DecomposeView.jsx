/* Decompose: take the document apart into the things it is actually made of.

   Text and vectors come out of the operator list, images out of pdf.js's decoded
   objects. Each tab produces files you can open somewhere else — .txt, .json,
   .png, .svg — never a screenshot of one. */
import React from "react";
import { Badge, Button, Card, Checkbox, Input, Table, Tabs } from "../ds/baseplate.jsx";
import { useSession } from "../state/session.jsx";
import { useToast } from "../components/ToastHost.jsx";
import { Progress } from "../components/Progress.jsx";
import { asJson, asPlainText, extractText } from "../lib/extract-text.js";
import { extractFonts, fontFileName } from "../lib/extract-fonts.js";
import { extractImages } from "../lib/extract-images.js";
import { pageToSvg } from "../lib/extract-vectors.js";
import { makeZip, safeName } from "../lib/pack.js";
import { parseRanges } from "../lib/ranges.js";
import { baseName, canvasToBlob, formatBytes, plural, saveBlob, yieldToUi } from "../lib/util.js";

const TABS = [
  { id: "text", label: "Text" },
  { id: "images", label: "Images" },
  { id: "vectors", label: "Vectors" },
  { id: "info", label: "Fonts and metadata" },
];

export function DecomposeView() {
  const [tab, setTab] = React.useState("text");
  const session = useSession();
  const sourceName = React.useMemo(
    function () {
      const first = Object.values(session.state.sources)[0];
      return baseName(first ? first.name : "document");
    },
    [session.state.sources]
  );

  return (
    <>
      <div className="toolbar" style={{ paddingBottom: 0 }}>
        <Tabs items={TABS} value={tab} onChange={setTab} />
      </div>
      <div className="view__body view__body--pad">
        {tab === "text" ? <TextTab name={sourceName} /> : null}
        {tab === "images" ? <ImagesTab name={sourceName} /> : null}
        {tab === "vectors" ? <VectorsTab name={sourceName} /> : null}
        {tab === "info" ? <InfoTab name={sourceName} /> : null}
      </div>
    </>
  );
}

/** Tick-box selection over a list of extracted assets. */
function usePicks(items) {
  const [picked, setPicked] = React.useState([]);

  React.useEffect(
    function () {
      setPicked([]);
    },
    [items]
  );

  const set = React.useMemo(
    function () {
      return new Set(picked);
    },
    [picked]
  );

  return {
    picked: picked,
    has: function (id) {
      return set.has(id);
    },
    toggle: function (id) {
      setPicked(function (list) {
        return list.indexOf(id) === -1
          ? list.concat([id])
          : list.filter(function (x) {
              return x !== id;
            });
      });
    },
    all: function () {
      setPicked(
        (items || []).map(function (i) {
          return i.key;
        })
      );
    },
    setPicked: setPicked,
    clear: function () {
      setPicked([]);
    },
    subset: function () {
      return (items || []).filter(function (i) {
        return set.has(i.key);
      });
    },
  };
}

/** The row of selection controls above an asset grid. */
function PickBar({ picks, items, unit, onDownload }) {
  if (!items || !items.length) return null;
  const count = picks.picked.length;
  return (
    <div className="bp-row">
      <Button size="sm" variant="ghost" onClick={count === items.length ? picks.clear : picks.all}>
        {count === items.length ? "Clear selection" : "Select all"}
      </Button>
      <Badge variant={count ? "accent" : "neutral"} mono>
        {count ? count + " selected" : items.length + " " + unit}
      </Badge>
      <Button size="sm" disabled={!count} onClick={onDownload}>
        {count > 1 ? "Download " + count + " as zip" : "Download selected"}
      </Button>
    </div>
  );
}

function useRun() {
  const [progress, setProgress] = React.useState(null);
  const toast = useToast();
  async function run(label, job) {
    setProgress(0);
    try {
      return await job(setProgress);
    } catch (err) {
      toast(label + " failed", err && err.message ? err.message : "The document could not be read.", "danger");
      return null;
    } finally {
      setProgress(null);
    }
  }
  return { progress: progress, run: run };
}

/* ── text ───────────────────────────────────────────────────────────── */
function TextTab({ name }) {
  const session = useSession();
  const runner = useRun();
  const [markers, setMarkers] = React.useState(true);
  const [data, setData] = React.useState(null);

  async function extract() {
    const result = await runner.run("Text extraction", function (onProgress) {
      return extractText(session, session.state.pages, onProgress);
    });
    if (result) setData(result);
  }

  const plain = data ? asPlainText(data, markers) : "";
  const chars = plain.length;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 320px) 1fr", gap: "var(--gap-group)", alignItems: "start" }}>
      <Card title="Extract text" subtitle="Runs and line breaks are rebuilt from the glyph positions">
        <div className="stack">
          <Checkbox label="Mark page boundaries" description="Writes a --- page n --- line between pages." checked={markers} onChange={setMarkers} />
          {runner.progress !== null ? <Progress value={runner.progress} label="Reading pages" /> : null}
          <Button variant="primary" block onClick={extract} disabled={runner.progress !== null}>
            {runner.progress === null ? "Extract text" : "Working"}
          </Button>
          {data ? (
            <>
              <div className="bp-row">
                <Badge variant="neutral" mono>
                  {chars} characters
                </Badge>
                <Badge variant="neutral" mono>
                  {plural(data.length, "page", "pages")}
                </Badge>
              </div>
              <div className="bp-row">
                <Button
                  size="sm"
                  onClick={function () {
                    saveBlob(new Blob([plain], { type: "text/plain;charset=utf-8" }), name + ".txt");
                  }}
                >
                  Download .txt
                </Button>
                <Button
                  size="sm"
                  onClick={function () {
                    saveBlob(new Blob([asJson(data)], { type: "application/json" }), name + "-text.json");
                  }}
                >
                  Download .json
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={function () {
                    saveBlob(
                      makeZip(
                        data.map(function (p) {
                          return { name: safeName(name + "-p" + String(p.pageNumber).padStart(3, "0") + ".txt"), data: p.text };
                        })
                      ),
                      name + "-text.zip"
                    );
                  }}
                >
                  One file per page
                </Button>
              </div>
            </>
          ) : (
            <span className="bp-hint">The JSON export keeps every run's position, size and font name.</span>
          )}
        </div>
      </Card>

      <Card title="Preview">
        {data ? (
          chars ? (
            <pre className="pre">{plain.slice(0, 40000)}</pre>
          ) : (
            <div className="empty">
              No text was found. This document is probably scanned images — try Decompose → Images.
            </div>
          )
        ) : (
          <div className="empty">Nothing extracted yet.</div>
        )}
      </Card>
    </div>
  );
}

/* ── images ─────────────────────────────────────────────────────────── */
function ImagesTab({ name }) {
  const session = useSession();
  const runner = useRun();
  const [items, setItems] = React.useState(null);
  const picks = usePicks(items);

  async function extract() {
    const result = await runner.run("Image extraction", async function (onProgress) {
      const found = await extractImages(session, session.state.pages, onProgress);
      const perPage = new Map();
      return found.map(function (entry) {
        const seq = (perPage.get(entry.pageNumber) || 0) + 1;
        perPage.set(entry.pageNumber, seq);
        const preview = document.createElement("canvas");
        const scale = Math.min(1, 320 / Math.max(entry.canvas.width, entry.canvas.height));
        preview.width = Math.max(1, Math.round(entry.canvas.width * scale));
        preview.height = Math.max(1, Math.round(entry.canvas.height * scale));
        const ctx = preview.getContext("2d");
        ctx.drawImage(entry.canvas, 0, 0, preview.width, preview.height);
        return Object.assign({}, entry, { key: entry.id + "-p" + entry.pageNumber, seq: seq, previewUrl: preview.toDataURL("image/png") });
      });
    });
    if (result) setItems(result);
  }

  function fileNameFor(entry) {
    return safeName(name + "-p" + String(entry.pageNumber).padStart(3, "0") + "-" + entry.seq + "-" + entry.width + "x" + entry.height + ".png");
  }

  async function downloadOne(entry) {
    const blob = await canvasToBlob(entry.canvas, "image/png");
    saveBlob(blob, fileNameFor(entry));
  }

  async function downloadMany(list, zipName) {
    if (list.length === 1) {
      await downloadOne(list[0]);
      return;
    }
    const files = [];
    for (const entry of list) {
      /* eslint-disable no-await-in-loop */
      const blob = await canvasToBlob(entry.canvas, "image/png");
      files.push({ name: fileNameFor(entry), data: new Uint8Array(await blob.arrayBuffer()) });
      await yieldToUi();
    }
    saveBlob(makeZip(files), zipName);
  }

  const totalPixels = items
    ? items.reduce(function (n, e) {
        return n + e.width * e.height;
      }, 0)
    : 0;

  return (
    <div className="stack stack--group">
      <Card title="Extract images" subtitle="Every image XObject and stencil mask the pages draw">
        <div className="stack">
          {runner.progress !== null ? <Progress value={runner.progress} label="Decoding images" /> : null}
          <div className="bp-row">
            <Button variant="primary" onClick={extract} disabled={runner.progress !== null}>
              {runner.progress === null ? "Extract images" : "Working"}
            </Button>
            {items && items.length ? (
              <Button
                onClick={function () {
                  downloadMany(items, name + "-images.zip");
                }}
              >
                Download all as zip
              </Button>
            ) : null}
            {items ? (
              <Badge variant="neutral" mono>
                {(totalPixels / 1e6).toFixed(1)} MP
              </Badge>
            ) : null}
          </div>
          <span className="bp-hint">
            Images come out at their stored resolution, as PNG. The DPI column is how densely each one is placed on the page, which is what matters
            when you compress.
          </span>
        </div>
      </Card>

      {items ? (
        items.length ? (
          <>
            <PickBar
              picks={picks}
              items={items}
              unit="images"
              onDownload={function () {
                downloadMany(picks.subset(), name + "-images.zip");
              }}
            />
            <div className="asset-grid">
              {items.map(function (entry) {
                return (
                  <div
                    className={picks.has(entry.key) ? "asset is-selected" : "asset"}
                    key={entry.key}
                    onClick={function () {
                      picks.toggle(entry.key);
                    }}
                  >
                    <div className="asset__pick">
                      <Checkbox checked={picks.has(entry.key)} onChange={function () {
                        picks.toggle(entry.key);
                      }} />
                    </div>
                    <div className="asset__frame">
                      <img src={entry.previewUrl} alt="" />
                    </div>
                    <div className="thumb__foot">
                      <span>page {entry.pageNumber}</span>
                      <span>
                        {entry.width}×{entry.height}
                      </span>
                    </div>
                    <div className="bp-row" style={{ justifyContent: "space-between" }}>
                      <span className="mono muted">{entry.mask ? "mask" : entry.dpi ? entry.dpi + " DPI" : ""}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={function (e) {
                          e.stopPropagation();
                          downloadOne(entry);
                        }}
                      >
                        PNG
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="empty">No raster images are used by these pages.</div>
        )
      ) : null}
    </div>
  );
}

/* ── vectors ────────────────────────────────────────────────────────── */
function VectorsTab({ name }) {
  const session = useSession();
  const runner = useRun();
  const toast = useToast();
  const pages = session.state.pages;
  /* the whole document by default — narrowing it is the user's call, and a
     silent default of page 1 made it look like extraction had missed pages */
  const [range, setRange] = React.useState(function () {
    return pages.length > 1 ? "1-" + pages.length : "1";
  });
  const [withText, setWithText] = React.useState(false);
  const [withImages, setWithImages] = React.useState(false);
  const [items, setItems] = React.useState(null);
  const picks = usePicks(items);

  const parsed = parseRanges(range, pages.length);

  /* follow the document when pages are added or removed, unless the user has
     narrowed the range themselves */
  const lastFull = React.useRef(pages.length > 1 ? "1-" + pages.length : "1");
  React.useEffect(
    function () {
      const full = pages.length > 1 ? "1-" + pages.length : "1";
      setRange(function (current) {
        return current === lastFull.current ? full : current;
      });
      lastFull.current = full;
    },
    [pages.length]
  );

  function fileNameFor(item) {
    return safeName(name + "-p" + String(item.pageNumber).padStart(3, "0") + ".svg");
  }

  function downloadMany(list) {
    if (!list.length) return;
    if (list.length === 1) {
      saveBlob(new Blob([list[0].svg], { type: "image/svg+xml" }), fileNameFor(list[0]));
      return;
    }
    saveBlob(
      makeZip(
        list.map(function (item) {
          return { name: fileNameFor(item), data: item.svg };
        })
      ),
      name + "-vectors.zip"
    );
  }

  async function extract() {
    if (parsed.error) return;
    const result = await runner.run("Vector extraction", async function (onProgress) {
      const out = [];
      for (let i = 0; i < parsed.indices.length; i += 1) {
        const index = parsed.indices[i];
        const wp = pages[index];
        if (wp.blank) continue;
        /* eslint-disable no-await-in-loop */
        const pdfPage = await session.getPdfPage(wp.srcId, wp.index);
        const svg = await pageToSvg(pdfPage, session.metaFor(wp), wp.rotate, { includeText: withText, includeImages: withImages });
        out.push({ key: "p" + (index + 1), pageNumber: index + 1, svg: svg.svg, stats: svg.stats });
        onProgress((i + 1) / parsed.indices.length);
        await yieldToUi();
      }
      return out;
    });
    if (result) {
      setItems(result);
      const skipped = result.reduce(function (n, r) {
        return n + r.stats.skippedShadings;
      }, 0);
      if (skipped) toast("Some shadings were skipped", skipped + " gradient fills use a pattern type SVG cannot express.", "warning");
    }
  }

  return (
    <div className="stack stack--group">
      <Card title="Extract vector graphics" subtitle="Paths, clips, line styles and gradients, rebuilt as SVG">
        <div className="stack">
          <div className="grid-2">
            <Input
              label="Pages"
              value={range}
              placeholder="1-4, 9"
              error={parsed.error || undefined}
              hint={parsed.error ? undefined : parsed.indices.length + " of " + pages.length + " pages"}
              onChange={function (e) {
                setRange(e.target.value);
              }}
            />
            <div className="stack stack--tight">
              <Checkbox label="Include text" description="As positioned <text>, not outlines." checked={withText} onChange={setWithText} />
              <Checkbox label="Include raster images" description="Embedded as base64. Makes files much larger." checked={withImages} onChange={setWithImages} />
            </div>
          </div>
          {runner.progress !== null ? <Progress value={runner.progress} label="Converting pages" /> : null}
          <div className="bp-row">
            <Button variant="primary" onClick={extract} disabled={Boolean(parsed.error) || runner.progress !== null}>
              {runner.progress === null ? "Extract SVG" : "Working"}
            </Button>
            {items && items.length > 1 ? (
              <Button
                onClick={function () {
                  downloadMany(items);
                }}
              >
                Download all as zip
              </Button>
            ) : null}
          </div>
          <span className="bp-hint">
            Text and images are left out unless you ask for them — they have their own tabs, and a pure vector file is usually what you want in a
            drawing program.
          </span>
        </div>
      </Card>

      {items ? (
        items.length ? (
          <>
            <PickBar
              picks={picks}
              items={items}
              unit="pages"
              onDownload={function () {
                downloadMany(picks.subset());
              }}
            />
            <div className="asset-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
              {items.map(function (item) {
                return (
                  <div
                    className={picks.has(item.key) ? "asset is-selected" : "asset"}
                    key={item.key}
                    onClick={function () {
                      picks.toggle(item.key);
                    }}
                  >
                    <div className="asset__pick">
                      <Checkbox
                        checked={picks.has(item.key)}
                        onChange={function () {
                          picks.toggle(item.key);
                        }}
                      />
                    </div>
                    <div
                      className="asset__frame asset__frame--paper"
                      style={{ height: 240 }}
                      dangerouslySetInnerHTML={{ __html: item.svg.replace(/^<\?xml[^>]*\?>\s*/, "") }}
                    />
                    <div className="thumb__foot">
                      <span>page {item.pageNumber}</span>
                      <span>{formatBytes(item.svg.length)}</span>
                    </div>
                    <div className="bp-row" style={{ justifyContent: "space-between" }}>
                      <span className="mono muted">
                        {item.stats.paths} paths{item.stats.clips ? " · " + item.stats.clips + " clips" : ""}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={function (e) {
                          e.stopPropagation();
                          downloadMany([item]);
                        }}
                      >
                        SVG
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="empty">Those pages contain no vector artwork.</div>
        )
      ) : null}
    </div>
  );
}

/* ── fonts and metadata ─────────────────────────────────────────────── */
function InfoTab({ name }) {
  const session = useSession();
  const runner = useRun();
  const [fonts, setFonts] = React.useState(null);
  const [info, setInfo] = React.useState(null);
  const picks = usePicks(fonts);

  React.useEffect(
    function () {
      let cancelled = false;
      const sources = Object.values(session.state.sources);
      Promise.all(
        sources.map(function (s) {
          return s.pdf.getMetadata().then(
            function (m) {
              return { name: s.name, size: s.size, pages: s.pageCount, info: m.info || {} };
            },
            function () {
              return { name: s.name, size: s.size, pages: s.pageCount, info: {} };
            }
          );
        })
      ).then(function (all) {
        if (!cancelled) setInfo(all);
      });
      return function () {
        cancelled = true;
      };
    },
    [session.state.sources]
  );

  async function scanFonts() {
    const result = await runner.run("Font scan", function (onProgress) {
      return extractFonts(session, session.state.pages, onProgress);
    });
    if (result)
      setFonts(
        result.map(function (f) {
          return Object.assign({}, f, { key: f.id });
        })
      );
  }

  function downloadFont(entry) {
    saveBlob(new Blob([entry.bytes], { type: entry.mimetype || "font/ttf" }), safeName(fontFileName(entry, name)));
  }

  function downloadFonts(list) {
    const files = list.filter(function (f) {
      return f.embedded;
    });
    if (!files.length) return;
    if (files.length === 1) {
      downloadFont(files[0]);
      return;
    }
    saveBlob(
      makeZip(
        files.map(function (f) {
          return { name: safeName(fontFileName(f, name)), data: f.bytes };
        })
      ),
      name + "-fonts.zip"
    );
  }

  const embeddable = (fonts || []).filter(function (f) {
    return f.embedded;
  });
  const pickedEmbeddable = picks.subset().filter(function (f) {
    return f.embedded;
  });

  return (
    <div className="stack stack--group">
      {(info || []).map(function (file) {
        return (
          <Card key={file.name} title={file.name} subtitle={plural(file.pages, "page", "pages") + " · " + formatBytes(file.size)}>
            <dl className="kv">
              <dt>Title</dt>
              <dd>{file.info.Title || "—"}</dd>
              <dt>Author</dt>
              <dd>{file.info.Author || "—"}</dd>
              <dt>Subject</dt>
              <dd>{file.info.Subject || "—"}</dd>
              <dt>Keywords</dt>
              <dd>{file.info.Keywords || "—"}</dd>
              <dt>Producer</dt>
              <dd>{file.info.Producer || "—"}</dd>
              <dt>Creator</dt>
              <dd>{file.info.Creator || "—"}</dd>
              <dt>PDF version</dt>
              <dd className="mono">{file.info.PDFFormatVersion || "—"}</dd>
              <dt>Encrypted</dt>
              <dd>{file.info.IsEncrypted ? "yes" : "no"}</dd>
              <dt>Linearized</dt>
              <dd>{file.info.IsLinearized ? "yes" : "no"}</dd>
            </dl>
          </Card>
        );
      })}

      <Card
        title="Fonts"
        subtitle="Every face the working pages actually set text in"
        actions={
          <Button size="sm" variant="ghost" onClick={scanFonts} disabled={runner.progress !== null}>
            {runner.progress === null ? (fonts ? "Rescan" : "Scan") : "Reading"}
          </Button>
        }
      >
        <div className="stack">
          {runner.progress !== null ? <Progress value={runner.progress} label="Reading pages" /> : null}

          {embeddable.length ? (
            <div className="bp-row">
              <Button
                size="sm"
                variant="ghost"
                onClick={
                  picks.picked.length === embeddable.length
                    ? picks.clear
                    : function () {
                        picks.setPicked(
                          embeddable.map(function (f) {
                            return f.key;
                          })
                        );
                      }
                }
              >
                {picks.picked.length === embeddable.length ? "Clear selection" : "Select all embedded"}
              </Button>
              <Badge variant={pickedEmbeddable.length ? "accent" : "neutral"} mono>
                {pickedEmbeddable.length ? pickedEmbeddable.length + " selected" : embeddable.length + " embedded"}
              </Badge>
              <Button
                size="sm"
                disabled={!pickedEmbeddable.length}
                onClick={function () {
                  downloadFonts(pickedEmbeddable);
                }}
              >
                {pickedEmbeddable.length > 1 ? "Download " + pickedEmbeddable.length + " as zip" : "Download selected"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={function () {
                  downloadFonts(embeddable);
                }}
              >
                Download all
              </Button>
            </div>
          ) : null}

          <Table
            columns={[
              {
                key: "pick",
                label: "",
                width: "5%",
                render: function (r) {
                  return r.entry.embedded ? (
                    <Checkbox
                      checked={picks.has(r.entry.key)}
                      onChange={function () {
                        picks.toggle(r.entry.key);
                      }}
                    />
                  ) : null;
                },
              },
              {
                key: "name",
                label: "Face",
                render: function (r) {
                  return (
                    <div className="stack stack--tight" style={{ gap: 2 }}>
                      <span>{r.entry.name}</span>
                      {r.entry.family && r.entry.family !== r.entry.name ? <span className="bp-hint">{r.entry.family}</span> : null}
                    </div>
                  );
                },
              },
              {
                key: "type",
                label: "Type",
                width: "18%",
                render: function (r) {
                  return <span className="mono muted">{[r.entry.type, r.entry.subtype].filter(Boolean).join(" · ") || "—"}</span>;
                },
              },
              {
                key: "state",
                label: "File",
                width: "16%",
                render: function (r) {
                  return r.entry.embedded ? (
                    <Badge variant="success" dot>
                      {formatBytes(r.entry.bytes.length)}
                    </Badge>
                  ) : (
                    <Badge variant="neutral">not embedded</Badge>
                  );
                },
              },
              { key: "pageCount", label: "Pages", numeric: true, width: "10%" },
              { key: "runs", label: "Runs", numeric: true, width: "10%" },
              {
                key: "action",
                label: "",
                width: "12%",
                render: function (r) {
                  return r.entry.embedded ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={function () {
                        downloadFont(r.entry);
                      }}
                    >
                      .{r.entry.extension}
                    </Button>
                  ) : null;
                },
              },
            ]}
            rows={(fonts || []).map(function (f) {
              return { id: f.key, entry: f, pageCount: f.pageCount, runs: f.runs };
            })}
            empty={fonts ? "No text is set on these pages." : "Not scanned yet."}
          />

          {fonts ? (
            <span className="bp-hint">
              Embedded faces come back as pdf.js rebuilds them for the browser, so a Type 1 or CFF font arrives as OpenType — the same outlines, not
              the same bytes. Faces marked "not embedded" exist only as a name in the file; there is nothing to extract. Check the licence before
              reusing any of them.
            </span>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
