/* A flat accent bar. The gradient is reserved for the seven places the design
   system allows, and a progress fill is not one of them. */
import React from "react";

export function Progress({ value, label }) {
  const pct = Math.round(Math.max(0, Math.min(1, value || 0)) * 100);
  return (
    <div className="stack stack--tight" role="status">
      {label ? (
        <div className="bp-row" style={{ justifyContent: "space-between" }}>
          <span className="bp-hint">{label}</span>
          <span className="mono muted">{pct}%</span>
        </div>
      ) : null}
      <div className="prog" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="prog__fill" style={{ width: pct + "%" }} />
      </div>
    </div>
  );
}
