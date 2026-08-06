/* Compress. The analysis is there so the choice of preset is informed: if a scan
   is already 96 DPI, rasterising at 150 makes the file bigger, and the numbers
   say so before you spend a minute on it. */
import React from "react";
import { Badge, Button, Card, Checkbox, Radio, Slider } from "../ds/baseplate.jsx";
import { useSession } from "../state/session.jsx";
import { useToast } from "../components/ToastHost.jsx";
import { Progress } from "../components/Progress.jsx";
import { PRESETS, analyze, compress, presetByValue } from "../lib/compress.js";
import { baseName, formatBytes, plural, saveBlob } from "../lib/util.js";

export function CompressView() {
  const session = useSession();
  const toast = useToast();
  const pages = session.state.pages;
  const [preset, setPreset] = React.useState("balanced");
  const [dpi, setDpi] = React.useState(150);
  const [quality, setQuality] = React.useState(75);
  const [grayscale, setGrayscale] = React.useState(false);
  const [keepText, setKeepText] = React.useState(true);
  const [stats, setStats] = React.useState(null);
  const [analyzing, setAnalyzing] = React.useState(null);
  const [progress, setProgress] = React.useState(null);
  const [result, setResult] = React.useState(null);

  const originalBytes = Object.values(session.state.sources).reduce(function (n, s) {
    return n + s.size;
  }, 0);
  const chosen = presetByValue(preset);
  const useDpi = preset === "custom" ? dpi : chosen.dpi;
  const useQuality = preset === "custom" ? quality / 100 : chosen.quality;

  React.useEffect(
    function () {
      setResult(null);
    },
    [preset, dpi, quality, grayscale, keepText]
  );

  async function runAnalysis() {
    setAnalyzing(0);
    try {
      const s = await analyze(session, pages, setAnalyzing);
      setStats(s);
    } catch (err) {
      toast("Analysis failed", err && err.message ? err.message : "The document could not be read.", "danger");
    } finally {
      setAnalyzing(null);
    }
  }

  async function run() {
    setProgress(0);
    setResult(null);
    try {
      const out = await compress(session, {
        mode: preset === "rebuild" ? "rebuild" : "raster",
        dpi: useDpi,
        quality: useQuality,
        grayscale: grayscale,
        keepText: keepText,
        onProgress: setProgress,
      });
      setResult(out);
      const delta = originalBytes ? 1 - out.bytes.length / originalBytes : 0;
      toast(
        "Compressed",
        formatBytes(originalBytes) + " → " + formatBytes(out.bytes.length) + (delta > 0 ? " (" + Math.round(delta * 100) + "% smaller)" : " (no saving)"),
        delta > 0 ? "success" : "warning"
      );
    } catch (err) {
      toast("Compression failed", err && err.message ? err.message : "The document could not be rewritten.", "danger");
    } finally {
      setProgress(null);
    }
  }

  function download() {
    const first = Object.values(session.state.sources)[0];
    saveBlob(new Blob([result.bytes], { type: "application/pdf" }), baseName(first ? first.name : "document") + "-compressed.pdf");
  }

  const saving = result && originalBytes ? 1 - result.bytes.length / originalBytes : null;

  return (
    <div className="view__body view__body--pad">
      <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, 380px) 1fr", gap: "var(--gap-group)", alignItems: "start" }}>
        <Card title="Method" subtitle={plural(pages.length, "page", "pages") + " · " + formatBytes(originalBytes) + " in"}>
          <div className="stack">
            <Radio
              options={PRESETS.map(function (p) {
                return { value: p.value, label: p.label + (p.hint ? " · " + p.hint : ""), description: p.description };
              })}
              value={preset}
              onChange={setPreset}
              variant="card"
            />

            {preset === "custom" ? (
              <>
                <Slider
                  label="Resolution"
                  min={60}
                  max={300}
                  step={6}
                  value={dpi}
                  format={function (v) {
                    return v + " DPI";
                  }}
                  onChange={setDpi}
                />
                <Slider
                  label="JPEG quality"
                  min={25}
                  max={95}
                  step={5}
                  value={quality}
                  format={function (v) {
                    return v + "%";
                  }}
                  onChange={setQuality}
                />
              </>
            ) : null}

            {preset !== "rebuild" ? (
              <div className="stack stack--tight">
                <Checkbox
                  label="Keep the text searchable"
                  description="Adds the original text back as an invisible layer over the image."
                  checked={keepText}
                  onChange={setKeepText}
                />
                <Checkbox label="Convert to grayscale" description="Drops colour. Usually another 20-40% off a scan." checked={grayscale} onChange={setGrayscale} />
                <span className="bp-hint">
                  Rasterising replaces live text and vectors with pixels. Anything drawn in Edit, including redaction boxes, is burnt in permanently.
                </span>
              </div>
            ) : (
              <span className="bp-hint">Pages are copied object for object into a freshly written file. Nothing is re-encoded.</span>
            )}

            {progress !== null ? <Progress value={progress} label="Rewriting pages" /> : null}

            <Button variant="primary" block onClick={run} disabled={progress !== null}>
              {progress === null ? "Compress" : "Working"}
            </Button>
          </div>
        </Card>

        <div className="stack">
          <Card
            title="What is in this document"
            actions={
              <Button size="sm" variant="ghost" onClick={runAnalysis} disabled={analyzing !== null}>
                {analyzing === null ? (stats ? "Re-analyse" : "Analyse") : "Reading"}
              </Button>
            }
          >
            {analyzing !== null ? (
              <Progress value={analyzing} label="Reading pages" />
            ) : stats ? (
              <dl className="kv">
                <dt>Pages</dt>
                <dd className="mono">{stats.pageCount}</dd>
                <dt>Embedded images</dt>
                <dd className="mono">{stats.imageCount}</dd>
                <dt>Image pixels</dt>
                <dd className="mono">{(stats.imagePixels / 1e6).toFixed(1)} MP</dd>
                <dt>Highest image resolution</dt>
                <dd className="mono">{stats.maxDpi ? stats.maxDpi + " DPI" : "—"}</dd>
                <dt>Characters of text</dt>
                <dd className="mono">{stats.charCount}</dd>
                <dt>Drawing operations</dt>
                <dd className="mono">{stats.vectorOps}</dd>
              </dl>
            ) : (
              <span className="bp-hint">Analysing counts the images, their real resolution and how much live text there is.</span>
            )}

            {stats && preset !== "rebuild" && !stats.imageCount ? (
              <div style={{ marginTop: "var(--space-3)" }}>
                <span className="bp-hint bp-hint--error">
                  There are no images here — the pages are text and vectors, which are already about as small as they get. Rasterising this document
                  will make it several times larger. Use Rebuild.
                </span>
              </div>
            ) : stats && stats.maxDpi && preset !== "rebuild" && useDpi > stats.maxDpi ? (
              <div style={{ marginTop: "var(--space-3)" }}>
                <span className="bp-hint bp-hint--error">
                  The images in this file top out at {stats.maxDpi} DPI. Rasterising at {useDpi} DPI will make the file larger, not smaller.
                </span>
              </div>
            ) : null}
          </Card>

          <Card title="Result" cap={Boolean(result)}>
            {result ? (
              <div className="stack">
                <dl className="kv">
                  <dt>Before</dt>
                  <dd className="mono">{formatBytes(originalBytes)}</dd>
                  <dt>After</dt>
                  <dd className="mono">{formatBytes(result.bytes.length)}</dd>
                  <dt>Change</dt>
                  <dd className="mono">{saving > 0 ? "−" + Math.round(saving * 100) + "%" : "+" + Math.round(-saving * 100) + "%"}</dd>
                  <dt>Method</dt>
                  <dd>{result.mode === "rebuild" ? "Rebuilt losslessly" : useDpi + " DPI, quality " + Math.round(useQuality * 100) + "%"}</dd>
                </dl>
                {result.droppedChars ? (
                  <span className="bp-hint bp-hint--error">
                    {result.droppedChars} characters in the invisible text layer are outside the standard font set and became question marks. Search
                    still works for the rest.
                  </span>
                ) : null}
                <div className="bp-row">
                  <Badge variant={saving > 0 ? "success" : "warning"} dot>
                    {saving > 0 ? Math.round(saving * 100) + "% smaller" : "no saving"}
                  </Badge>
                  <div className="toolbar__gap" />
                  <Button onClick={download}>Download</Button>
                </div>
              </div>
            ) : (
              <span className="bp-hint">Nothing has been compressed yet.</span>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
