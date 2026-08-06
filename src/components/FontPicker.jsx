/* A typeface picker that shows each name set in its own face.

   Built on the design system's select and menu classes rather than its Select
   component, because two things here are specific: every row needs its own
   font-family, and the stylesheet behind that face is only fetched once the row
   scrolls into view. Forty families would otherwise mean forty stylesheets on
   open. */
import React from "react";
import { CATEGORY_LABELS, GOOGLE, STANDARD, fontById, isGoogle, loadPreview } from "../lib/fonts.js";

const GROUPS = [
  { key: "standard", items: STANDARD },
  {
    key: "sans",
    items: GOOGLE.filter(function (f) {
      return f.category === "sans";
    }),
  },
  {
    key: "serif",
    items: GOOGLE.filter(function (f) {
      return f.category === "serif";
    }),
  },
  {
    key: "mono",
    items: GOOGLE.filter(function (f) {
      return f.category === "mono";
    }),
  },
  {
    key: "display",
    items: GOOGLE.filter(function (f) {
      return f.category === "display";
    }),
  },
  {
    key: "hand",
    items: GOOGLE.filter(function (f) {
      return f.category === "hand";
    }),
  },
];

export function FontPicker({ label, value, onChange }) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const rootRef = React.useRef(null);
  const listRef = React.useRef(null);
  const fieldId = React.useId();
  const current = fontById(value);

  React.useEffect(
    function () {
      if (!open) return undefined;
      function away(e) {
        if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
      }
      function esc(e) {
        if (e.key === "Escape") setOpen(false);
      }
      document.addEventListener("mousedown", away);
      document.addEventListener("keydown", esc);
      return function () {
        document.removeEventListener("mousedown", away);
        document.removeEventListener("keydown", esc);
      };
    },
    [open]
  );

  /* Load a family's stylesheet the moment its row is visible. */
  React.useEffect(
    function () {
      if (!open || !listRef.current) return undefined;
      const io = new IntersectionObserver(
        function (entries) {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              loadPreview(entry.target.dataset.fontId);
              io.unobserve(entry.target);
            }
          }
        },
        { root: listRef.current, rootMargin: "120px" }
      );
      for (const row of listRef.current.querySelectorAll("[data-font-id]")) io.observe(row);
      return function () {
        io.disconnect();
      };
    },
    [open, query]
  );

  /* The chosen face is always previewed, open or not. */
  React.useEffect(
    function () {
      loadPreview(value);
    },
    [value]
  );

  const needle = query.trim().toLowerCase();
  const groups = GROUPS.map(function (group) {
    return {
      key: group.key,
      items: needle
        ? group.items.filter(function (f) {
            return f.name.toLowerCase().indexOf(needle) !== -1;
          })
        : group.items,
    };
  }).filter(function (g) {
    return g.items.length;
  });

  return (
    <div className="bp-field">
      {label ? (
        <label className="bp-label" htmlFor={fieldId}>
          {label}
        </label>
      ) : null}

      <div className="bp-select-root" ref={rootRef}>
        <button
          id={fieldId}
          type="button"
          className="bp-select bp-ring"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={function () {
            setOpen(function (o) {
              return !o;
            });
            setQuery("");
          }}
        >
          <span className="bp-select__value" style={{ fontFamily: current.css, fontSize: "var(--text-base)" }}>
            {current.name}
          </span>
          <span className={open ? "bp-caret is-up" : "bp-caret"} />
        </button>

        {open ? (
          <div className="bp-menu font-menu" role="listbox" aria-labelledby={fieldId}>
            <div className="font-menu__search">
              <input
                className="bp-input"
                placeholder="Search typefaces"
                autoFocus
                value={query}
                onChange={function (e) {
                  setQuery(e.target.value);
                }}
              />
            </div>

            <div className="font-menu__list" ref={listRef}>
              {groups.map(function (group) {
                return (
                  <div key={group.key}>
                    <div className="bp-menu__group">{CATEGORY_LABELS[group.key]}</div>
                    {group.items.map(function (font) {
                      const on = font.id === value;
                      return (
                        <div
                          key={font.id}
                          role="option"
                          aria-selected={on}
                          data-font-id={font.id}
                          className={on ? "bp-menu__item is-selected" : "bp-menu__item"}
                          onClick={function () {
                            onChange(font.id);
                            setOpen(false);
                          }}
                        >
                          <span style={{ fontFamily: font.css, fontSize: 15, lineHeight: 1.3 }}>{font.name}</span>
                          {on ? <span className="bp-check" /> : null}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              {!groups.length ? <div className="bp-menu__item is-disabled">No typeface matches that.</div> : null}
            </div>

            <div className="font-menu__note">Google faces are fetched from the network. The first three need nothing.</div>
          </div>
        ) : null}
      </div>

      {isGoogle(value) ? <span className="bp-hint">Embedded at regular weight, subset to the characters you use.</span> : null}
    </div>
  );
}
