/* Baseplate primitives — vendored from the design system's components/ directory
   and converted from the babel-standalone bundle to ES modules. Behaviour is
   unchanged; the only edits are the React import and the named exports.
   Do not restyle these here: every value already comes from a token. */
import React from "react";

/* ── Button ─────────────────────────────────────────── */
export function Button({
  children,
  variant = "secondary",
  size = "md",
  iconOnly = false,
  block = false,
  disabled = false,
  type = "button",
  className = "",
  ...rest
}) {
  const cls = ["bp-btn", "bp-ring", "bp-btn--" + variant];
  if (size !== "md") cls.push("bp-btn--" + size);
  if (iconOnly) cls.push("bp-btn--icon");
  if (block) cls.push("bp-btn--block");
  if (className) cls.push(className);

  return (
    <button type={type} className={cls.join(" ")} disabled={disabled} {...rest}>
      {children}
    </button>
  );
}

/* ── Input ─────────────────────────────────────────── */
export function Input({
  label,
  hint,
  error,
  prefix,
  suffix,
  required = false,
  id,
  className = "",
  ...rest
}) {
  const autoId = React.useId();
  const fieldId = id || autoId;
  const invalid = Boolean(error);

  const cls = ["bp-input"];
  if (invalid) cls.push("bp-input--invalid");
  if (prefix) cls.push("bp-input--with-prefix");
  if (suffix) cls.push("bp-input--with-suffix");
  if (className) cls.push(className);

  return (
    <div className="bp-field">
      {label ? (
        <label className="bp-label" htmlFor={fieldId}>
          {label}
          {required ? <span className="bp-label__req">*</span> : null}
        </label>
      ) : null}

      <div className="bp-input-wrap">
        {prefix ? <span className="bp-affix bp-affix--prefix">{prefix}</span> : null}
        <input id={fieldId} className={cls.join(" ")} aria-invalid={invalid || undefined} {...rest} />
        {suffix ? <span className="bp-affix bp-affix--suffix">{suffix}</span> : null}
      </div>

      {error ? (
        <span className="bp-hint bp-hint--error">{error}</span>
      ) : hint ? (
        <span className="bp-hint">{hint}</span>
      ) : null}
    </div>
  );
}

/* ── Textarea ─────────────────────────────────────────── */
export function Textarea({
  label,
  hint,
  error,
  required = false,
  rows = 4,
  maxLength,
  showCount = false,
  value,
  defaultValue,
  onChange,
  id,
  className = "",
  ...rest
}) {
  const autoId = React.useId();
  const fieldId = id || autoId;
  const invalid = Boolean(error);
  const controlled = value !== undefined;
  const [inner, setInner] = React.useState(defaultValue || "");
  const text = controlled ? value : inner;

  function handle(e) {
    if (!controlled) setInner(e.target.value);
    if (onChange) onChange(e);
  }

  const cls = ["bp-input"];
  if (invalid) cls.push("bp-input--invalid");
  if (className) cls.push(className);

  return (
    <div className="bp-field">
      {label ? (
        <label className="bp-label" htmlFor={fieldId}>
          {label}
          {required ? <span className="bp-label__req">*</span> : null}
        </label>
      ) : null}

      <textarea
        id={fieldId}
        className={cls.join(" ")}
        rows={rows}
        maxLength={maxLength}
        value={text}
        onChange={handle}
        aria-invalid={invalid || undefined}
        {...rest}
      />

      {showCount && maxLength ? (
        <span className="bp-counter">
          {String(text).length}/{maxLength}
        </span>
      ) : null}

      {error ? (
        <span className="bp-hint bp-hint--error">{error}</span>
      ) : hint ? (
        <span className="bp-hint">{hint}</span>
      ) : null}
    </div>
  );
}

/* ── Select ─────────────────────────────────────────── */
export function Select({
  label,
  hint,
  error,
  options = [],
  value,
  onChange,
  placeholder = "Select...",
  disabled = false,
  required = false,
  id,
  className = "",
}) {
  const autoId = React.useId();
  const fieldId = id || autoId;
  const [open, setOpen] = React.useState(false);
  const [up, setUp] = React.useState(false);
  const [cursor, setCursor] = React.useState(0);
  const root = React.useRef(null);
  const invalid = Boolean(error);

  const selected = options.find(function (o) {
    return o.value === value;
  });

  React.useEffect(
    function () {
      if (!open || !root.current) return;
      /* open upward when there is no room below (dialog footers, last table rows) */
      const box = root.current.getBoundingClientRect();
      const need = Math.min(246, options.length * 30 + 8) + 8;
      setUp(box.bottom + need > window.innerHeight && box.top > need);
    },
    [open, options.length]
  );

  React.useEffect(
    function () {
      if (!open) return;
      function away(e) {
        if (root.current && !root.current.contains(e.target)) setOpen(false);
      }
      document.addEventListener("mousedown", away);
      return function () {
        document.removeEventListener("mousedown", away);
      };
    },
    [open]
  );

  function pick(opt) {
    if (opt.disabled) return;
    if (onChange) onChange(opt.value, opt);
    setOpen(false);
  }

  function keys(e) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open && options[cursor]) pick(options[cursor]);
      else setOpen(true);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const step = e.key === "ArrowDown" ? 1 : -1;
      setCursor(function (c) {
        const n = options.length;
        return (c + step + n) % n;
      });
    }
  }

  const cls = ["bp-select", "bp-ring"];
  if (className) cls.push(className);

  return (
    <div className="bp-field">
      {label ? (
        <label className="bp-label" htmlFor={fieldId}>
          {label}
          {required ? <span className="bp-label__req">*</span> : null}
        </label>
      ) : null}

      <div className="bp-select-root" ref={root}>
        <button
          id={fieldId}
          type="button"
          className={cls.join(" ")}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          onClick={function () {
            setOpen(function (o) {
              return !o;
            });
          }}
          onKeyDown={keys}
          style={invalid ? { borderColor: "var(--danger)" } : undefined}
        >
          <span className={selected ? "bp-select__value" : "bp-select__value is-placeholder"}>
            {selected ? selected.label : placeholder}
          </span>
          <span className={open ? "bp-caret is-up" : "bp-caret"} />
        </button>

        {open ? (
          <div className={up ? "bp-menu bp-menu--up" : "bp-menu"} role="listbox" aria-labelledby={fieldId}>
            {options.map(function (o, i) {
              const item = ["bp-menu__item"];
              if (o.value === value) item.push("is-selected");
              else if (i === cursor) item.push("is-active");
              if (o.disabled) item.push("is-disabled");
              return (
                <div
                  key={String(o.value)}
                  role="option"
                  aria-selected={o.value === value}
                  className={item.join(" ")}
                  onMouseEnter={function () {
                    setCursor(i);
                  }}
                  onClick={function () {
                    pick(o);
                  }}
                >
                  <span>{o.label}</span>
                  {o.value === value ? (
                    <span className="bp-check" />
                  ) : o.hint ? (
                    <span className="bp-menu__sub">{o.hint}</span>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {error ? (
        <span className="bp-hint bp-hint--error">{error}</span>
      ) : hint ? (
        <span className="bp-hint">{hint}</span>
      ) : null}
    </div>
  );
}

/* ── Radio ─────────────────────────────────────────── */
export function Radio({
  label,
  hint,
  options = [],
  value,
  onChange,
  name,
  layout = "column",
  variant = "plain",
  disabled = false,
}) {
  const autoName = React.useId();
  const groupName = name || autoName;

  return (
    <div className="bp-field">
      {label ? <span className="bp-label">{label}</span> : null}

      <div
        className={layout === "row" ? "bp-radio-group bp-radio-group--row" : "bp-radio-group"}
        role="radiogroup"
        aria-label={typeof label === "string" ? label : undefined}
      >
        {options.map(function (o) {
          const off = disabled || o.disabled;
          const on = o.value === value;
          const cls = ["bp-radio"];
          if (variant === "card") cls.push("bp-radio--card");
          if (off) cls.push("is-disabled");
          if (on && variant === "card") cls.push("is-selected");

          return (
            <label key={String(o.value)} className={cls.join(" ")}>
              <input
                type="radio"
                name={groupName}
                checked={on}
                disabled={off}
                onChange={function () {
                  if (onChange) onChange(o.value, o);
                }}
                style={{ position: "absolute", opacity: 0, width: 1, height: 1, margin: 0 }}
              />
              <span className={on ? "bp-radio__dot is-checked" : "bp-radio__dot"} />
              <span className="bp-radio__text">
                <span className="bp-radio__label">{o.label}</span>
                {o.description ? <span className="bp-radio__desc">{o.description}</span> : null}
              </span>
            </label>
          );
        })}
      </div>

      {hint ? <span className="bp-hint">{hint}</span> : null}
    </div>
  );
}

/* ── Switch ─────────────────────────────────────────── */
export function Switch({ checked = false, onChange, label, description, size = "md", disabled = false, id }) {
  const autoId = React.useId();
  const fieldId = id || autoId;

  const cls = ["bp-switch"];
  if (size === "sm") cls.push("bp-switch--sm");
  if (checked) cls.push("is-on");

  const control = (
    <button
      id={fieldId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={!label && typeof description === "string" ? description : undefined}
      className={cls.join(" ")}
      disabled={disabled}
      onClick={function () {
        if (onChange) onChange(!checked);
      }}
    >
      <span className="bp-switch__knob" />
    </button>
  );

  if (!label && !description) return control;

  return (
    <div className="bp-switch-row" style={disabled ? { opacity: 0.55 } : undefined}>
      <span className="bp-radio__text">
        {label ? (
          <label className="bp-radio__label" htmlFor={fieldId} style={{ cursor: disabled ? "not-allowed" : "pointer" }}>
            {label}
          </label>
        ) : null}
        {description ? <span className="bp-radio__desc">{description}</span> : null}
      </span>
      {control}
    </div>
  );
}

/* ── Checkbox ─────────────────────────────────────────── */
export function Checkbox({ checked = false, indeterminate = false, onChange, label, description, disabled = false, id }) {
  const autoId = React.useId();
  const fieldId = id || autoId;

  const box = ["bp-cb-box"];
  if (indeterminate) box.push("is-indeterminate");
  else if (checked) box.push("is-checked");

  return (
    <label className={disabled ? "bp-radio is-disabled" : "bp-radio"} htmlFor={fieldId}>
      <input
        id={fieldId}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={function (e) {
          if (onChange) onChange(e.target.checked);
        }}
        style={{ position: "absolute", opacity: 0, width: 1, height: 1, margin: 0 }}
      />
      <span className={box.join(" ")}>{checked && !indeterminate ? <span className="bp-check" /> : null}</span>
      <span className="bp-radio__text">
        {label ? <span className="bp-radio__label">{label}</span> : null}
        {description ? <span className="bp-radio__desc">{description}</span> : null}
      </span>
    </label>
  );
}

/* ── Slider ─────────────────────────────────────────── */
export function Slider({ label, value = 50, min = 0, max = 100, step = 1, onChange, format, hint, disabled = false, id }) {
  const autoId = React.useId();
  const fieldId = id || autoId;
  const pct = ((value - min) / (max - min)) * 100;
  const shown = format ? format(value) : String(value);

  return (
    <div className="bp-field">
      {label || format ? (
        <div className="bp-slider-head">
          {label ? (
            <label className="bp-label" htmlFor={fieldId}>
              {label}
            </label>
          ) : (
            <span />
          )}
          <span className="bp-slider-val">{shown}</span>
        </div>
      ) : null}

      <input
        id={fieldId}
        type="range"
        className="bp-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={function (e) {
          if (onChange) onChange(Number(e.target.value));
        }}
        style={{ "--bp-pct": pct + "%" }}
      />

      {hint ? <span className="bp-hint">{hint}</span> : null}
    </div>
  );
}

/* ── Accordion ─────────────────────────────────────────── */
/* Animates between measured pixel heights, then releases to `auto` so the panel
   reflows with its content. CSS keyword interpolation (height: auto, 0fr -> 1fr)
   does not commit on a class toggle in Chrome, so the height lives here. */
function usePanelHeight(isOpen) {
  const ref = React.useRef(null);
  const first = React.useRef(true);

  React.useEffect(
    function () {
      const el = ref.current;
      if (!el) return;

      if (first.current) {
        first.current = false;
        el.style.height = isOpen ? "auto" : "0px";
        return;
      }

      const target = isOpen ? el.scrollHeight : 0;

      if (isOpen) {
        el.style.height = "0px";
      } else {
        el.style.height = el.scrollHeight + "px";
      }

      /* force a style flush so the browser has a start value to animate from */
      void el.offsetHeight;
      el.style.height = target + "px";

      /* Settle on the final value: `auto` when open, so the panel reflows with its
         content; `0` when closed. A timeout backs transitionend up — where the
         transition is suppressed or never commits the event does not fire. */
      var timer = null;
      function settle(force) {
        el.removeEventListener("transitionend", done);
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (force) el.style.transition = "none";
        el.style.height = isOpen ? "auto" : "0px";
        if (force) {
          void el.offsetHeight;
          el.style.transition = "";
        }
      }
      function done(e) {
        if (e.target !== el || e.propertyName !== "height") return;
        settle(false);
      }
      el.addEventListener("transitionend", done);
      timer = setTimeout(function () {
        settle(true);
      }, 400);
      return function () {
        el.removeEventListener("transitionend", done);
        if (timer) clearTimeout(timer);
      };
    },
    [isOpen]
  );

  return ref;
}

function AccordionItem({ item, isOpen, onToggle }) {
  const panelRef = usePanelHeight(isOpen);

  return (
    <div className={isOpen ? "bp-acc__item is-open" : "bp-acc__item"}>
      <span className="bp-acc__bar" />
      <button type="button" className="bp-acc__trigger" aria-expanded={isOpen} onClick={onToggle}>
        <span className="bp-acc__title">{item.title}</span>
        {item.meta ? <span className="bp-acc__meta">{item.meta}</span> : null}
        <span className="bp-acc__sign" />
      </button>
      <div className="bp-acc__wrap">
        <div className="bp-acc__panel" ref={panelRef}>
          <div className="bp-acc__inner">{item.content}</div>
        </div>
      </div>
    </div>
  );
}

export function Accordion({ items = [], defaultOpen = [], multiple = false, flush = false }) {
  const [open, setOpen] = React.useState(function () {
    return Array.isArray(defaultOpen) ? defaultOpen.slice() : [defaultOpen];
  });

  function toggle(id) {
    setOpen(function (cur) {
      const has = cur.indexOf(id) !== -1;
      if (has)
        return cur.filter(function (x) {
          return x !== id;
        });
      return multiple ? cur.concat([id]) : [id];
    });
  }

  return (
    <div className={flush ? "bp-acc bp-acc--flush" : "bp-acc"}>
      {items.map(function (it, i) {
        const id = it.id || String(i);
        return (
          <AccordionItem
            key={id}
            item={it}
            isOpen={open.indexOf(id) !== -1}
            onToggle={function () {
              toggle(id);
            }}
          />
        );
      })}
    </div>
  );
}

/* ── Tabs ─────────────────────────────────────────── */
export function Tabs({ items = [], value, onChange, variant = "underline" }) {
  const active = value !== undefined ? value : items[0] && items[0].id;

  return (
    <div className={variant === "pill" ? "bp-tabs bp-tabs--pill" : "bp-tabs"} role="tablist">
      {items.map(function (it) {
        const on = it.id === active;
        return (
          <button
            key={it.id}
            type="button"
            role="tab"
            aria-selected={on}
            className={on ? "bp-tab is-active" : "bp-tab"}
            onClick={function () {
              if (onChange) onChange(it.id);
            }}
          >
            {it.label}
            {it.count !== undefined ? <span className="bp-tab__count">{it.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/* ── Badge ─────────────────────────────────────────── */
export function Badge({ children, variant = "neutral", dot = false, mono = false }) {
  const cls = ["bp-badge", "bp-badge--" + variant];
  if (mono) cls.push("bp-badge--mono");
  return (
    <span className={cls.join(" ")}>
      {dot ? <span className="bp-badge__dot" /> : null}
      {children}
    </span>
  );
}

/* ── Dialog ─────────────────────────────────────────── */
export function Dialog({ open = false, onClose, title, children, footer, width = 440, dismissable = true }) {
  React.useEffect(
    function () {
      if (!open || !dismissable) return;
      function esc(e) {
        if (e.key === "Escape" && onClose) onClose();
      }
      document.addEventListener("keydown", esc);
      return function () {
        document.removeEventListener("keydown", esc);
      };
    },
    [open, dismissable, onClose]
  );

  if (!open) return null;

  return (
    <div
      className="bp-overlay"
      onMouseDown={function (e) {
        if (dismissable && e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="bp-dialog" role="dialog" aria-modal="true" style={{ maxWidth: width }}>
        <div className="bp-dialog__head">
          <span className="bp-dialog__title">{title}</span>
          {dismissable ? <button type="button" className="bp-close" aria-label="Close" onClick={onClose} /> : null}
        </div>
        <div className="bp-dialog__body">{children}</div>
        {footer ? <div className="bp-dialog__foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/* ── Toast ─────────────────────────────────────────── */
export function Toast({ title, message, variant = "accent", onClose, action }) {
  const cls = ["bp-toast"];
  if (variant !== "accent") cls.push("bp-toast--" + variant);

  return (
    <div className={cls.join(" ")} role="status">
      <div className="bp-toast__body">
        {title ? <div className="bp-toast__title">{title}</div> : null}
        {message ? <div className="bp-toast__msg">{message}</div> : null}
      </div>
      {action || null}
      {onClose ? <button type="button" className="bp-close" aria-label="Dismiss" onClick={onClose} /> : null}
    </div>
  );
}

/* ── Tooltip ─────────────────────────────────────────── */
export function Tooltip({ content, side = "top", children }) {
  const [show, setShow] = React.useState(false);

  return (
    <span
      className="bp-tt"
      onMouseEnter={function () {
        setShow(true);
      }}
      onMouseLeave={function () {
        setShow(false);
      }}
      onFocus={function () {
        setShow(true);
      }}
      onBlur={function () {
        setShow(false);
      }}
    >
      {children}
      {show && content ? (
        <span className={"bp-tt__bubble bp-tt__bubble--" + side} role="tooltip">
          {content}
        </span>
      ) : null}
    </span>
  );
}

/* ── Card ─────────────────────────────────────────── */
export function Card({ title, subtitle, actions, children, footer, cap = false, variant = "default", className = "", ...rest }) {
  const cls = ["bp-card"];
  if (variant !== "default") cls.push("bp-card--" + variant);
  if (className) cls.push(className);

  return (
    <div className={cls.join(" ")} {...rest}>
      {cap ? <div className="bp-card__cap" /> : null}
      {title || actions ? (
        <div className="bp-card__head">
          <div>
            <div className="bp-card__title">{title}</div>
            {subtitle ? <div className="bp-card__sub">{subtitle}</div> : null}
          </div>
          {actions ? <div className="bp-row">{actions}</div> : null}
        </div>
      ) : null}
      {children ? <div className="bp-card__body">{children}</div> : null}
      {footer ? <div className="bp-card__foot">{footer}</div> : null}
    </div>
  );
}

/* ── Table ─────────────────────────────────────────── */
export function Table({ columns = [], rows = [], compact = false, empty = "No records." }) {
  return (
    <div className="bp-table-wrap">
      <table className={compact ? "bp-table bp-table--compact" : "bp-table"}>
        <thead>
          <tr>
            {columns.map(function (c) {
              return (
                <th key={c.key} className={c.numeric ? "is-numeric" : undefined} style={c.width ? { width: c.width } : undefined}>
                  {c.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} style={{ color: "var(--text-muted)", textAlign: "center", padding: "28px 12px" }}>
                {empty}
              </td>
            </tr>
          ) : (
            rows.map(function (r, i) {
              return (
                <tr key={r.id || i}>
                  {columns.map(function (c) {
                    return (
                      <td key={c.key} className={c.numeric ? "is-numeric" : undefined}>
                        {c.render ? c.render(r) : r[c.key]}
                      </td>
                    );
                  })}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
