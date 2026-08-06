/* The page organiser: select, reorder by dragging, rotate, delete, duplicate,
   insert blanks and merge in other files. Nothing here touches the source bytes —
   it all rewrites the working page list, which is what Save reads. */
import React from "react";
import { Badge, Button, Checkbox, Dialog, Select } from "../ds/baseplate.jsx";
import { useSession } from "../state/session.jsx";
import { useToast } from "../components/ToastHost.jsx";
import { Thumb } from "../components/Thumb.jsx";
import { displaySize } from "../lib/geometry.js";
import { assemble } from "../lib/export.js";
import { baseName, formatBytes, plural, saveBlob, uid } from "../lib/util.js";

const BLANK_SIZES = [
  { value: "match", label: "Match the first page" },
  { value: "a4", label: "A4 portrait", size: [595.28, 841.89] },
  { value: "a4l", label: "A4 landscape", size: [841.89, 595.28] },
  { value: "letter", label: "US Letter portrait", size: [612, 792] },
  { value: "letterl", label: "US Letter landscape", size: [792, 612] },
];

export function PagesView({ onOpenFiles }) {
  const session = useSession();
  const toast = useToast();
  const pages = session.state.pages;
  const selected = session.state.selected;
  const [dropTarget, setDropTarget] = React.useState(null);
  const [blankOpen, setBlankOpen] = React.useState(false);
  const [blankSize, setBlankSize] = React.useState("match");
  const dragRef = React.useRef(null);
  const fileInput = React.useRef(null);

  const selectedSet = React.useMemo(
    function () {
      return new Set(selected);
    },
    [selected]
  );

  function isSelected(id) {
    return selectedSet.has(id);
  }

  function toggleOne(id) {
    session.select(
      selectedSet.has(id)
        ? selected.filter(function (x) {
            return x !== id;
          })
        : selected.concat([id])
    );
  }

  /* Delete works on the selection from anywhere in this view. */
  React.useEffect(
    function () {
      function onKey(e) {
        if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
        if ((e.key === "Delete" || e.key === "Backspace") && selected.length) {
          e.preventDefault();
          remove();
        }
        if (e.key === "Escape") session.select([]);
      }
      window.addEventListener("keydown", onKey);
      return function () {
        window.removeEventListener("keydown", onKey);
      };
    },
    [selected, pages]
  );

  function toggle(page, e) {
    const index = pages.indexOf(page);
    if (e.shiftKey && selected.length) {
      const lastIndex = pages.findIndex(function (p) {
        return p.id === selected[selected.length - 1];
      });
      const from = Math.min(index, lastIndex < 0 ? index : lastIndex);
      const to = Math.max(index, lastIndex < 0 ? index : lastIndex);
      const ids = pages.slice(from, to + 1).map(function (p) {
        return p.id;
      });
      session.select(Array.from(new Set(selected.concat(ids))));
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      session.select(
        isSelected(page.id)
          ? selected.filter(function (id) {
              return id !== page.id;
            })
          : selected.concat([page.id])
      );
      return;
    }
    session.select(isSelected(page.id) && selected.length === 1 ? [] : [page.id]);
  }

  const targets = selected.length
    ? pages.filter(function (p) {
        return selectedSet.has(p.id);
      })
    : pages;

  function rotate(delta) {
    const ids = new Set(
      targets.map(function (p) {
        return p.id;
      })
    );
    session.setPages(
      pages.map(function (p) {
        return ids.has(p.id) ? Object.assign({}, p, { rotate: (((p.rotate + delta) % 360) + 360) % 360 }) : p;
      })
    );
  }

  function remove(ids) {
    const target = ids && ids.length ? new Set(ids) : selectedSet;
    if (!target.size) return;
    const next = pages.filter(function (p) {
      return !target.has(p.id);
    });
    if (next.length === pages.length) return;
    session.setPages(next, []);
    toast(
      "Deleted",
      plural(pages.length - next.length, "page", "pages") + " removed. Undo puts them back, and the file on disk is untouched either way.",
      "success"
    );
  }

  function duplicate() {
    if (!selected.length) return;
    const next = [];
    for (const page of pages) {
      next.push(page);
      if (selectedSet.has(page.id)) next.push(Object.assign({}, page, { id: uid("pg") }));
    }
    session.setPages(next);
  }

  function move(direction) {
    if (!selected.length) return;
    const chosen = pages.filter(function (p) {
      return selectedSet.has(p.id);
    });
    const rest = pages.filter(function (p) {
      return !selectedSet.has(p.id);
    });
    session.setPages(direction === "start" ? chosen.concat(rest) : rest.concat(chosen));
  }

  function insertBlank() {
    const option = BLANK_SIZES.find(function (b) {
      return b.value === blankSize;
    });
    let size = option && option.size;
    if (!size) {
      const first = pages[0];
      const meta = first && !first.blank ? session.metaFor(first) : null;
      const display = meta ? displaySize(meta, first.rotate) : { width: 595.28, height: 841.89 };
      size = [display.width, display.height];
    }
    const blank = { id: uid("pg"), blank: true, width: size[0], height: size[1], rotate: 0 };
    const at = selected.length
      ? pages.findIndex(function (p) {
          return p.id === selected[selected.length - 1];
        }) + 1
      : pages.length;
    const next = pages.slice(0, at).concat([blank], pages.slice(at));
    session.setPages(next, [blank.id]);
    setBlankOpen(false);
  }

  function onDragStart(page, e) {
    const ids = selectedSet.has(page.id) ? selected : [page.id];
    dragRef.current = ids;
    if (!selectedSet.has(page.id)) session.select([page.id]);
    e.dataTransfer.effectAllowed = "move";
    try {
      e.dataTransfer.setData("text/plain", page.id);
    } catch (err) {
      /* Safari is picky about setData outside a user gesture */
    }
  }

  function onDragOver(page, e) {
    if (!dragRef.current) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    setDropTarget({ id: page.id, before: e.clientX < box.left + box.width / 2 });
  }

  function onDrop() {
    const ids = dragRef.current;
    const target = dropTarget;
    dragRef.current = null;
    setDropTarget(null);
    if (!ids || !target) return;

    const moving = new Set(ids);
    const chosen = pages.filter(function (p) {
      return moving.has(p.id);
    });
    const rest = pages.filter(function (p) {
      return !moving.has(p.id);
    });
    let at = rest.findIndex(function (p) {
      return p.id === target.id;
    });
    if (at === -1) at = rest.length;
    else if (!target.before) at += 1;
    session.setPages(rest.slice(0, at).concat(chosen, rest.slice(at)));
  }

  async function extractSelection() {
    if (!selected.length) return;
    const chosen = pages.filter(function (p) {
      return selectedSet.has(p.id);
    });
    try {
      const result = await assemble(session, { pages: chosen });
      const first = Object.values(session.state.sources)[0];
      saveBlob(new Blob([result.bytes], { type: "application/pdf" }), baseName(first ? first.name : "document") + "-extract.pdf");
      toast("Extracted", plural(chosen.length, "page", "pages") + " · " + formatBytes(result.bytes.length), "success");
    } catch (err) {
      toast("Extract failed", err && err.message ? err.message : "Those pages could not be written.", "danger");
    }
  }

  return (
    <>
      <div className="toolbar">
        <Button
          size="sm"
          variant="ghost"
          onClick={function () {
            session.select(
              selected.length === pages.length
                ? []
                : pages.map(function (p) {
                    return p.id;
                  })
            );
          }}
        >
          {selected.length === pages.length ? "Clear selection" : "Select all"}
        </Button>
        <Badge variant={selected.length ? "accent" : "neutral"} mono>
          {selected.length ? selected.length + " selected" : pages.length + " pages"}
        </Badge>

        <div className="toolbar__div" />

        <Button
          size="sm"
          variant="ghost"
          onClick={function () {
            rotate(-90);
          }}
        >
          Rotate left
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={function () {
            rotate(90);
          }}
        >
          Rotate right
        </Button>
        <Button size="sm" variant="ghost" disabled={!selected.length} onClick={duplicate}>
          Duplicate
        </Button>
        <Button
          size="sm"
          variant={selected.length ? "danger" : "ghost"}
          disabled={!selected.length}
          onClick={function () {
            remove();
          }}
          title="Delete the selected pages (Del)"
        >
          {selected.length ? "Delete " + selected.length : "Delete"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!selected.length}
          onClick={function () {
            move("start");
          }}
        >
          To front
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!selected.length}
          onClick={function () {
            move("end");
          }}
        >
          To back
        </Button>

        <div className="toolbar__gap" />

        <Button
          size="sm"
          variant="ghost"
          onClick={function () {
            setBlankOpen(true);
          }}
        >
          Insert blank
        </Button>
        <Button
          size="sm"
          onClick={function () {
            fileInput.current.click();
          }}
        >
          Merge file with…
        </Button>
        <Button size="sm" variant="primary" disabled={!selected.length} onClick={extractSelection}>
          Extract selection
        </Button>
      </div>

      <div className="view__body view__body--pad" onDragEnd={onDrop}>
        <div className="thumbs">
          {pages.map(function (page, i) {
            const meta = page.blank ? null : session.metaFor(page);
            const size = page.blank ? { width: page.width, height: page.height } : displaySize(meta, page.rotate);
            const classes = ["thumb"];
            if (isSelected(page.id)) classes.push("is-selected");
            if (dropTarget && dropTarget.id === page.id) classes.push(dropTarget.before ? "is-drop-before" : "is-drop-after");
            const annotCount = session.annotsFor(page.id).length;

            return (
              <div
                key={page.id}
                className={classes.join(" ")}
                draggable
                onDragStart={function (e) {
                  onDragStart(page, e);
                }}
                onDragOver={function (e) {
                  onDragOver(page, e);
                }}
                onDrop={onDrop}
                onClick={function (e) {
                  toggle(page, e);
                }}
              >
                <div
                  className="asset__pick"
                  onClick={function (e) {
                    e.stopPropagation();
                  }}
                >
                  <Checkbox
                    checked={isSelected(page.id)}
                    onChange={function () {
                      toggleOne(page.id);
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="thumb__delete"
                  title={"Delete page " + (i + 1)}
                  aria-label={"Delete page " + (i + 1)}
                  onClick={function (e) {
                    e.stopPropagation();
                    remove([page.id]);
                  }}
                >
                  <span className="bp-close" aria-hidden="true" />
                </button>
                <Thumb page={page} maxWidth={220} />
                <div className="thumb__foot">
                  <span>{i + 1}</span>
                  <span>
                    {page.blank ? "blank" : Math.round(size.width) + "×" + Math.round(size.height)}
                    {page.rotate ? " " + page.rotate + "°" : ""}
                    {annotCount ? " · " + annotCount : ""}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        style={{ display: "none" }}
        onChange={function (e) {
          /* explicitly additive: this is the button that grows the document */
          onOpenFiles(e.target.files, { replace: false });
          e.target.value = "";
        }}
      />

      <Dialog
        open={blankOpen}
        onClose={function () {
          setBlankOpen(false);
        }}
        title="Insert a blank page"
        width={380}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={function () {
                setBlankOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" onClick={insertBlank}>
              Insert
            </Button>
          </>
        }
      >
        <div className="stack">
          <Select
            label="Page size"
            value={blankSize}
            options={BLANK_SIZES}
            onChange={setBlankSize}
            hint={selected.length ? "The page goes in after the last selected page." : "The page goes in at the end."}
          />
        </div>
      </Dialog>
    </>
  );
}
