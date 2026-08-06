/* Split. Every part is assembled the same way Save is, so the pieces carry the
   same rotations, page order and annotations as the working document. */
import React from "react";
import { Badge, Button, Card, Input, Radio, Table } from "../ds/baseplate.jsx";
import { useSession } from "../state/session.jsx";
import { useToast } from "../components/ToastHost.jsx";
import { Progress } from "../components/Progress.jsx";
import { describeIndices, planSplit } from "../lib/ranges.js";
import { assemble } from "../lib/export.js";
import { makeZip, safeName } from "../lib/pack.js";
import { baseName, formatBytes, plural, saveBlob } from "../lib/util.js";

const MODES = [
  { value: "every", label: "Every N pages", description: "Fixed-size chunks, in order." },
  { value: "single", label: "One file per page", description: "As many files as there are pages." },
  { value: "at", label: "At page numbers", description: "Cut before the pages you list." },
  { value: "ranges", label: "Custom ranges", description: "One output file per line." },
  { value: "selection", label: "Selected pages", description: "Everything picked in Pages, as one file." },
];

export function SplitView() {
  const session = useSession();
  const toast = useToast();
  const pages = session.state.pages;
  const [mode, setMode] = React.useState("every");
  const [size, setSize] = React.useState("1");
  const [at, setAt] = React.useState("");
  const [ranges, setRanges] = React.useState("1-2\n3-");
  const [results, setResults] = React.useState(null);
  const [progress, setProgress] = React.useState(null);

  const sourceName = React.useMemo(
    function () {
      const first = Object.values(session.state.sources)[0];
      return baseName(first ? first.name : "document");
    },
    [session.state.sources]
  );

  const plan = React.useMemo(
    function () {
      if (mode === "selection") {
        const chosen = session.state.selected;
        const indices = pages
          .map(function (p, i) {
            return chosen.indexOf(p.id) !== -1 ? i : -1;
          })
          .filter(function (i) {
            return i !== -1;
          });
        return { parts: indices.length ? [{ indices: indices }] : [], error: indices.length ? null : "Nothing is selected in Pages." };
      }
      return planSplit(mode, pages, { size: parseInt(size, 10) || 1, at: at, ranges: ranges });
    },
    [mode, size, at, ranges, pages, session.state.selected]
  );

  React.useEffect(
    function () {
      setResults(null);
    },
    [mode, size, at, ranges]
  );

  async function run() {
    if (plan.error || !plan.parts.length) return;
    setProgress(0);
    const built = [];
    try {
      for (let i = 0; i < plan.parts.length; i += 1) {
        const part = plan.parts[i];
        const subset = part.indices.map(function (index) {
          return pages[index];
        });
        /* eslint-disable no-await-in-loop */
        const result = await assemble(session, { pages: subset });
        built.push({
          name: safeName(sourceName + "-" + (part.label ? part.label.replace(/[,\s]+/g, "_") : String(i + 1).padStart(2, "0")) + ".pdf"),
          bytes: result.bytes,
          pages: part.indices,
        });
        setProgress((i + 1) / plan.parts.length);
      }
      setResults(built);
      toast("Split ready", plural(built.length, "file", "files") + " built.", "success");
    } catch (err) {
      toast("Split failed", err && err.message ? err.message : "The parts could not be written.", "danger");
    } finally {
      setProgress(null);
    }
  }

  function downloadAll() {
    const blob = makeZip(
      results.map(function (r) {
        return { name: r.name, data: r.bytes };
      })
    );
    saveBlob(blob, sourceName + "-split.zip");
  }

  return (
    <div className="view__body view__body--pad">
      <div style={{ display: "grid", gridTemplateColumns: "minmax(280px, 360px) 1fr", gap: "var(--gap-group)", alignItems: "start" }}>
        <Card title="How to split" subtitle={plural(pages.length, "page", "pages") + " in the working document"}>
          <div className="stack">
            <Radio options={MODES} value={mode} onChange={setMode} variant="card" />

            {mode === "every" ? (
              <Input
                label="Pages per file"
                type="number"
                min="1"
                max={String(pages.length)}
                value={size}
                onChange={function (e) {
                  setSize(e.target.value);
                }}
              />
            ) : null}

            {mode === "at" ? (
              <Input
                label="Start a new file at page"
                placeholder="4, 9, 15"
                value={at}
                hint="Comma separated page numbers."
                error={plan.error && mode === "at" ? plan.error : undefined}
                onChange={function (e) {
                  setAt(e.target.value);
                }}
              />
            ) : null}

            {mode === "ranges" ? (
              <div className="bp-field">
                <label className="bp-label" htmlFor="split-ranges">
                  Ranges
                </label>
                <textarea
                  id="split-ranges"
                  className="bp-input"
                  rows={5}
                  value={ranges}
                  onChange={function (e) {
                    setRanges(e.target.value);
                  }}
                />
                {plan.error && mode === "ranges" ? (
                  <span className="bp-hint bp-hint--error">{plan.error}</span>
                ) : (
                  <span className="bp-hint">One file per line. "1-2" is a range, "5" a single page, "8-" runs to the end.</span>
                )}
              </div>
            ) : null}

            {progress !== null ? <Progress value={progress} label="Building files" /> : null}

            <Button variant="primary" block disabled={Boolean(plan.error) || !plan.parts.length || progress !== null} onClick={run}>
              {progress === null ? "Create " + plan.parts.length + " files" : "Working"}
            </Button>
          </div>
        </Card>

        <div className="stack">
          {plan.error ? <span className="bp-hint bp-hint--error">{plan.error}</span> : null}

          <Table
            columns={[
              { key: "n", label: "File", width: "18%" },
              { key: "pages", label: "Pages" },
              { key: "count", label: "Count", numeric: true, width: "12%" },
              { key: "size", label: "Size", numeric: true, width: "14%" },
              { key: "action", label: "", width: "16%" },
            ]}
            rows={plan.parts.map(function (part, i) {
              const built = results ? results[i] : null;
              return {
                id: String(i),
                n: <span className="mono">{String(i + 1).padStart(2, "0")}</span>,
                pages: describeIndices(part.indices),
                count: part.indices.length,
                size: built ? formatBytes(built.bytes.length) : "—",
                action: built ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={function () {
                      saveBlob(new Blob([built.bytes], { type: "application/pdf" }), built.name);
                    }}
                  >
                    Download
                  </Button>
                ) : null,
              };
            })}
            empty="Choose how to split to see the parts."
          />

          {results ? (
            <div className="bp-row">
              <Badge variant="success" dot>
                {plural(results.length, "file", "files")} ready
              </Badge>
              <div className="toolbar__gap" />
              <Button onClick={downloadAll}>Download all as zip</Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
