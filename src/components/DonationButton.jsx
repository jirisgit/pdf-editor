/* The donation popover.

   Two ways to reach Stripe, picked by configuration:

   · VITE_CHECKOUT_ENDPOINT — a POST route that validates the amount server-side
     and returns { url }. api/checkout.js in this repo is that route. This is the
     arrangement the donation spec describes, and the only one where a custom
     amount can be trusted, because the browser never dictates the charge.
   · VITE_PAYMENT_LINK — a Stripe Payment Link. No server at all, which suits a
     static deployment of this app; the amount is then whatever the link is set
     to, so the preset buttons step aside and say so.

   With neither set the button does not render, so a build that was never wired
   up does not show a dead control. */
import React from "react";
import { Button } from "../ds/baseplate.jsx";
import { CURRENCIES, currencySymbol, guessCurrency } from "../lib/currency.js";

const PRESETS = [3, 5, 10];
const ENDPOINT = import.meta.env.VITE_CHECKOUT_ENDPOINT || "";
const PAYMENT_LINK = import.meta.env.VITE_PAYMENT_LINK || "";

export function isDonationConfigured() {
  return Boolean(ENDPOINT || PAYMENT_LINK);
}

export function DonationButton() {
  const [open, setOpen] = React.useState(false);
  const [currency, setCurrency] = React.useState(guessCurrency);
  const [amount, setAmount] = React.useState(5);
  const [custom, setCustom] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  const rootRef = React.useRef(null);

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

  if (!isDonationConfigured()) return null;

  const effective = custom.trim() !== "" ? Number(custom) : amount;

  async function donate() {
    setError(null);

    if (!ENDPOINT) {
      /* A payment link carries its own amount and currency. */
      window.location.href = PAYMENT_LINK;
      return;
    }

    if (!Number.isFinite(effective) || effective < 1) {
      setError("Enter an amount of at least 1.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: effective, currency: currency }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || "Checkout could not be started.");
      /* busy stays true on purpose — the page is leaving, and the button must not
         be clickable twice on the way out */
      window.location.href = data.url;
    } catch (err) {
      setError(err && err.message ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <div className="donate" ref={rootRef}>
      <Button
        size="sm"
        block
        aria-expanded={open}
        onClick={function () {
          setOpen(function (o) {
            return !o;
          });
        }}
      >
        Buy me a coffee
      </Button>

      {open ? (
        <div className="donate__pop" role="dialog" aria-label="Make a donation">
          <div className="stack stack--tight">
            <span className="bp-card__title">Support Folio</span>
            <span className="bp-hint">A small tip keeps this tool free and without accounts.</span>
          </div>

          {ENDPOINT ? (
            <>
              <div className="donate__grid">
                {PRESETS.map(function (v) {
                  const on = custom.trim() === "" && amount === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      className={on ? "donate__amount is-on" : "donate__amount"}
                      onClick={function () {
                        setAmount(v);
                        setCustom("");
                      }}
                    >
                      {currencySymbol(currency)}
                      {v}
                    </button>
                  );
                })}
              </div>

              <div className="bp-row bp-row--nowrap">
                <div className="bp-input-wrap" style={{ flex: 1 }}>
                  <span className="bp-affix bp-affix--prefix">{currencySymbol(currency)}</span>
                  <input
                    className="bp-input bp-input--with-prefix"
                    type="number"
                    min="1"
                    step="1"
                    placeholder="Custom"
                    aria-label="Custom amount"
                    value={custom}
                    onChange={function (e) {
                      setCustom(e.target.value);
                    }}
                  />
                </div>
                <select
                  className="bp-input"
                  style={{ width: 92, flex: "none" }}
                  aria-label="Currency"
                  value={currency}
                  onChange={function (e) {
                    setCurrency(e.target.value);
                  }}
                >
                  {Object.keys(CURRENCIES).map(function (code) {
                    return (
                      <option key={code} value={code}>
                        {CURRENCIES[code].label}
                      </option>
                    );
                  })}
                </select>
              </div>
            </>
          ) : (
            <span className="bp-hint">Payment opens on Stripe's own page.</span>
          )}

          <Button variant="primary" block disabled={busy} onClick={donate}>
            {busy
              ? "Redirecting"
              : ENDPOINT
              ? "Donate " + currencySymbol(currency) + (Number.isFinite(effective) && effective > 0 ? effective : "")
              : "Continue to Stripe"}
          </Button>

          {error ? <span className="bp-hint bp-hint--error">{error}</span> : null}
          <span className="bp-hint">Card details are handled by Stripe. Your files never leave this tab either way.</span>
        </div>
      ) : null}
    </div>
  );
}

/** Reads the ?donation= parameter Stripe redirects back with, once. */
export function useDonationReturn(toast) {
  React.useEffect(
    function () {
      let url;
      try {
        url = new URL(window.location.href);
      } catch (err) {
        return;
      }
      const state = url.searchParams.get("donation");
      if (!state) return;

      if (state === "success") toast("Thank you", "Your support keeps Folio free.", "success");
      else toast("Donation cancelled", "Nothing was charged.", "neutral");

      url.searchParams.delete("donation");
      window.history.replaceState({}, "", url.toString());
    },
    [toast]
  );
}
