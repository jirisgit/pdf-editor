/* Folio — a PDF editor with no server behind it.

   The shell: gradient topbar, a fixed rail of tools, and one view at a time. The
   document lives in state/session.jsx; every view reads the same working page
   list, so a rotation made in Pages is what Split writes out. */
import React from "react";
import { Badge, Button, Dialog, Input } from "./ds/baseplate.jsx";
import { useSession, isModified } from "./state/session.jsx";
import { useToast } from "./components/ToastHost.jsx";
import { useOpener } from "./hooks/useOpener.jsx";
import { Progress } from "./components/Progress.jsx";
import { DonationButton, useDonationReturn } from "./components/DonationButton.jsx";
import { ViewerView } from "./views/ViewerView.jsx";
import { PagesView } from "./views/PagesView.jsx";
import { EditView } from "./views/EditView.jsx";
import { SplitView } from "./views/SplitView.jsx";
import { CompressView } from "./views/CompressView.jsx";
import { DecomposeView } from "./views/DecomposeView.jsx";
import { assemble } from "./lib/export.js";
import { baseName, formatBytes, plural, saveBlob } from "./lib/util.js";

const NAV = [
  { id: "view", label: "View" },
  { id: "pages", label: "Pages" },
  { id: "edit", label: "Edit" },
  { id: "split", label: "Split" },
  { id: "compress", label: "Compress" },
  { id: "decompose", label: "Decompose" },
];

const TITLES = {
  view: { title: "View", sub: "Read, zoom and search the working document" },
  pages: { title: "Pages", sub: "Reorder, rotate, delete and merge" },
  edit: { title: "Edit", sub: "Draw, type, highlight and redact on a page" },
  split: { title: "Split", sub: "Cut the document into separate files" },
  compress: { title: "Compress", sub: "Rebuild losslessly or rasterise to shrink" },
  decompose: { title: "Decompose", sub: "Pull out text, images, vectors and fonts" },
};

export default function App() {
  const session = useSession();
  const toast = useToast();
  const opener = useOpener();
  const [screen, setScreen] = React.useState("view");
  const [theme, setTheme] = React.useState(function () {
    return document.documentElement.getAttribute("data-theme") || "light";
  });
  const [dragging, setDragging] = React.useState(false);
  const [saveOpen, setSaveOpen] = React.useState(false);
  const [incoming, setIncoming] = React.useState(null);
  const fileInput = React.useRef(null);

  useDonationReturn(toast);

  const pages = session.state.pages;
  /* pages flattened by "apply redactions" become sources too — they are not
     files the user opened, so they stay out of the document summary */
  const sources = Object.values(session.state.sources).filter(function (s) {
    return !s.flattened;
  });
  const hasDoc = pages.length > 0;
  const primarySource = sources[0];

  /* theme swap — transitions are suppressed for the frame of the change, or every
     control stays painted in the old theme (see css/base.css) */
  React.useEffect(
    function () {
      const root = document.documentElement;
      const done = function () {
        root.removeAttribute("data-theming");
      };
      root.setAttribute("data-theming", "");
      root.setAttribute("data-theme", theme);
      void root.offsetHeight;
      const raf = requestAnimationFrame(done);
      const timer = setTimeout(done, 120);
      try {
        localStorage.setItem("folio.theme", theme);
      } catch (err) {
        /* private mode — the theme just will not persist */
      }
      return function () {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
        done();
      };
    },
    [theme]
  );

  React.useEffect(
    function () {
      function onKey(e) {
        const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (hasDoc) setSaveOpen(true);
          return;
        }
        if (typing) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          if (e.shiftKey) session.redo();
          else session.undo();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
          e.preventDefault();
          session.redo();
        }
      }
      window.addEventListener("keydown", onKey);
      return function () {
        window.removeEventListener("keydown", onKey);
      };
    },
    [session, hasDoc]
  );

  /* Opening replaces the working document; adding to it is the explicit "Merge
     file" action in Pages. Several files picked at once still land in one
     document. If there is unsaved work, ask first — and offer merge there. */
  function receive(files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    if (hasDoc && isModified(session.state)) setIncoming(list);
    else opener.openFiles(list, { replace: true });
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) receive(e.dataTransfer.files);
  }

  const meta = TITLES[screen];
  const totalBytes = sources.reduce(function (n, s) {
    return n + s.size;
  }, 0);

  return (
    <div
      className="app"
      onDragOver={function (e) {
        /* page tiles are dragged inside the app too — only react to real files */
        const types = e.dataTransfer ? Array.from(e.dataTransfer.types || []) : [];
        if (types.indexOf("Files") === -1) return;
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={function (e) {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <div className="bp-topbar" />

      <div className="app__main">
        <aside className="rail">
          <div className="rail__head">
            <span className="rail__brand">Folio</span>
            <button
              type="button"
              className="bp-btn bp-btn--ghost bp-btn--sm bp-ring"
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              onClick={function () {
                setTheme(theme === "dark" ? "light" : "dark");
              }}
              style={{ font: "var(--type-mono)", textTransform: "uppercase", letterSpacing: "var(--tracking-wide)", fontSize: 10 }}
            >
              {theme}
            </button>
          </div>

          <nav className="rail__nav">
            {NAV.map(function (n) {
              return (
                <button
                  key={n.id}
                  type="button"
                  className={n.id === screen ? "rail__item is-on" : "rail__item"}
                  disabled={!hasDoc}
                  onClick={function () {
                    setScreen(n.id);
                  }}
                >
                  <span>{n.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="rail__sep" />

          <div style={{ padding: "0 var(--space-4)" }} className="stack stack--tight">
            <span className="bp-eyebrow">Document</span>
            {hasDoc ? (
              <>
                <span className="bp-hint" style={{ overflowWrap: "anywhere" }}>
                  {primarySource ? primarySource.name : "Untitled"}
                  {sources.length > 1 ? " +" + (sources.length - 1) : ""}
                </span>
                <span className="mono muted">
                  {plural(pages.length, "page", "pages")} · {formatBytes(totalBytes)}
                </span>
              </>
            ) : (
              <span className="bp-hint">Nothing open.</span>
            )}
          </div>

          <div className="rail__foot">
            <Button
              size="sm"
              block
              onClick={function () {
                fileInput.current.click();
              }}
            >
              Open files
            </Button>
            {hasDoc ? (
              <Button
                size="sm"
                variant="ghost"
                block
                onClick={function () {
                  session.close();
                  setScreen("view");
                }}
              >
                Close document
              </Button>
            ) : null}
            <span className="bp-hint">Files are processed in this tab and never uploaded.</span>
            <DonationButton />
          </div>
        </aside>

        <main className="view">
          <header className="view__head">
            <div>
              <div className="view__title">{hasDoc ? meta.title : "Open a PDF"}</div>
              <div className="view__sub">{hasDoc ? meta.sub : "Drop a file anywhere in this window"}</div>
            </div>
            <div className="bp-row bp-row--nowrap">
              {opener.progress}
              <Button
                size="sm"
                variant="ghost"
                disabled={!session.state.past.length}
                onClick={session.undo}
                title="Undo (Ctrl+Z)"
              >
                Undo
              </Button>
              <Button size="sm" variant="ghost" disabled={!session.state.future.length} onClick={session.redo} title="Redo (Ctrl+Shift+Z)">
                Redo
              </Button>
              <Button
                size="sm"
                onClick={function () {
                  fileInput.current.click();
                }}
              >
                Open
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!hasDoc}
                onClick={function () {
                  setSaveOpen(true);
                }}
              >
                Save PDF
              </Button>
            </div>
          </header>

          {!hasDoc ? (
            <div className="view__body view__body--pad">
              <div className={dragging ? "drop is-over" : "drop"} style={{ maxWidth: 640, margin: "0 auto" }}>
                <div className="stack stack--tight" style={{ alignItems: "center" }}>
                  <span style={{ font: "var(--type-title)" }}>Drop a PDF here</span>
                  <span className="bp-hint">
                    Everything happens in your browser. Nothing is sent anywhere, and the app keeps working with the network off.
                  </span>
                </div>
                <Button
                  variant="primary"
                  onClick={function () {
                    fileInput.current.click();
                  }}
                >
                  Choose files
                </Button>
                {opener.busy ? <Progress value={opener.busy.value} label={"Reading " + opener.busy.name} /> : null}
              </div>
            </div>
          ) : (
            <>
              {screen === "view" ? <ViewerView /> : null}
              {screen === "pages" ? <PagesView onOpenFiles={opener.openFiles} /> : null}
              {screen === "edit" ? <EditView /> : null}
              {screen === "split" ? <SplitView /> : null}
              {screen === "compress" ? <CompressView /> : null}
              {screen === "decompose" ? <DecomposeView /> : null}
            </>
          )}
        </main>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        style={{ display: "none" }}
        onChange={function (e) {
          receive(e.target.files);
          e.target.value = "";
        }}
      />

      {opener.dialog}

      <Dialog
        open={Boolean(incoming)}
        onClose={function () {
          setIncoming(null);
        }}
        title="Replace the open document?"
        width={430}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={function () {
                setIncoming(null);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={function () {
                opener.openFiles(incoming, { replace: false });
                setIncoming(null);
              }}
            >
              Add to it instead
            </Button>
            <Button
              variant="danger"
              onClick={function () {
                opener.openFiles(incoming, { replace: true });
                setIncoming(null);
              }}
            >
              Replace
            </Button>
          </>
        }
      >
        <span>
          {incoming ? incoming.map(function (f) {
            return f.name;
          }).join(", ") : ""}{" "}
          is about to replace what is open. The current document has changes that have not been saved, and they will be lost.
        </span>
      </Dialog>

      <SaveDialog
        open={saveOpen}
        onClose={function () {
          setSaveOpen(false);
        }}
        session={session}
        toast={toast}
        defaultName={primarySource ? baseName(primarySource.name) + "-edited" : "document"}
      />

      {dragging ? (
        <div
          className="bp-overlay"
          style={{ pointerEvents: "none" }}
          aria-hidden="true"
        >
          <div className="bp-card" style={{ padding: "var(--space-8) var(--space-12)", font: "var(--type-title)" }}>
            Drop to open
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SaveDialog({ open, onClose, session, toast, defaultName }) {
  const [name, setName] = React.useState(defaultName);
  const [title, setTitle] = React.useState("");
  const [author, setAuthor] = React.useState("");
  const [progress, setProgress] = React.useState(null);

  React.useEffect(
    function () {
      if (open) {
        setName(defaultName);
        setProgress(null);
      }
    },
    [open, defaultName]
  );

  async function run() {
    setProgress(0);
    try {
      const result = await assemble(session, {
        metadata: { title: title, author: author },
        onProgress: setProgress,
      });
      saveBlob(new Blob([result.bytes], { type: "application/pdf" }), (name || "document") + ".pdf");
      const notes = [];
      if (result.droppedChars) notes.push(result.droppedChars + " characters were not encodable and became question marks");
      if (result.missingFonts && result.missingFonts.length) notes.push(result.missingFonts.join(", ") + " could not be downloaded, so that text is in Helvetica");
      toast(
        "Saved",
        plural(session.state.pages.length, "page", "pages") + " · " + formatBytes(result.bytes.length) + (notes.length ? " · " + notes.join(" · ") : ""),
        notes.length ? "warning" : "success"
      );
      onClose();
    } catch (err) {
      toast("Save failed", err && err.message ? err.message : "The document could not be written.", "danger");
    } finally {
      setProgress(null);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Save PDF"
      width={420}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={run} disabled={progress !== null}>
            {progress === null ? "Save" : "Writing"}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Input
          label="File name"
          value={name}
          suffix=".pdf"
          onChange={function (e) {
            setName(e.target.value);
          }}
        />
        <div className="grid-2">
          <Input
            label="Title"
            value={title}
            hint="Optional."
            onChange={function (e) {
              setTitle(e.target.value);
            }}
          />
          <Input
            label="Author"
            value={author}
            hint="Optional."
            onChange={function (e) {
              setAuthor(e.target.value);
            }}
          />
        </div>
        <div className="bp-row" style={{ gap: "var(--space-2)" }}>
          <Badge variant="neutral" mono>
            {session.state.pages.length}
          </Badge>
          <span className="bp-hint">pages, in the order shown in Pages, with every edit applied.</span>
        </div>
        {progress !== null ? <Progress value={progress} label="Writing pages" /> : null}
      </div>
    </Dialog>
  );
}
