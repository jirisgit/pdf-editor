/* Currency detection and Stripe amount helpers.

   Ported from the donation spec's lib/units.ts. Pure module, no dependencies,
   used by both the popover and the checkout endpoint.

   The spec reads the visitor's country from a platform header (x-vercel-ip-country
   and friends). Folio is a static app with no server in front of it, so the
   country comes from the browser's own locale instead — same result for almost
   everyone, and the dropdown is right there when it is wrong. */

export const CURRENCIES = {
  usd: { symbol: "$", label: "USD" },
  eur: { symbol: "€", label: "EUR" },
  gbp: { symbol: "£", label: "GBP" },
  czk: { symbol: "Kč", label: "CZK" },
  aud: { symbol: "A$", label: "AUD" },
  cad: { symbol: "C$", label: "CAD" },
  chf: { symbol: "CHF", label: "CHF" },
  pln: { symbol: "zł", label: "PLN" },
};

/* Stripe zero-decimal currencies: the amount is passed as-is, not multiplied by
   100. Multiplying blindly would charge those donors 100 times over. */
const ZERO_DECIMAL = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);

const EUROZONE = new Set([
  "AT", "BE", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV",
  "LT", "LU", "MT", "NL", "PT", "SK", "SI", "ES",
]);

/** ISO country code to currency. */
export function countryToCurrency(country) {
  if (!country) return "usd";
  const c = String(country).toUpperCase();
  switch (c) {
    case "US":
      return "usd";
    case "GB":
      return "gbp";
    case "CZ":
      return "czk";
    case "AU":
      return "aud";
    case "CA":
      return "cad";
    case "CH":
      return "chf";
    case "PL":
      return "pln";
    default:
      break;
  }
  if (EUROZONE.has(c)) return "eur";
  return "usd";
}

export function isAllowedCurrency(cur) {
  return Object.prototype.hasOwnProperty.call(CURRENCIES, String(cur).toLowerCase());
}

/** Major units (5 dollars) to the integer Stripe expects (500). */
export function toStripeAmount(major, cur) {
  if (ZERO_DECIMAL.has(String(cur).toLowerCase())) return Math.round(major);
  return Math.round(major * 100);
}

export function currencySymbol(cur) {
  const meta = CURRENCIES[String(cur).toLowerCase()];
  return meta ? meta.symbol : String(cur).toUpperCase();
}

/** Best guess at the visitor's currency, from the browser locale. */
export function guessCurrency() {
  try {
    const locales = [].concat(navigator.languages || [], [navigator.language || ""]);
    for (const tag of locales) {
      if (!tag) continue;
      const region = typeof Intl !== "undefined" && Intl.Locale ? new Intl.Locale(tag).region : (tag.split("-")[1] || "").toUpperCase();
      if (region) return countryToCurrency(region);
    }
  } catch (err) {
    /* fall through to the default */
  }
  return "usd";
}
