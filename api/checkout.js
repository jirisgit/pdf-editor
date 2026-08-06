/* POST /api/checkout — creates a Stripe Checkout session and returns { url }.
 *
 * Optional. Folio itself is static and needs no server; this exists only so the
 * donation popover can offer a custom amount, which requires a trusted party to
 * decide the charge. Deploy it as a Vercel/Netlify function (or port the handler
 * to Express, Hono, Workers — it is plain fetch), then point the client at it:
 *
 *     VITE_CHECKOUT_ENDPOINT=/api/checkout
 *
 * The Stripe SDK is deliberately not used: a form-encoded POST to the REST API
 * keeps this file dependency-free, which is what lets it run unchanged on Node
 * and on edge runtimes. Swap in `stripe` if you prefer the typed client.
 *
 * STRIPE_SECRET_KEY is read from the environment and must never appear in the
 * client bundle, the repo, or a VITE_-prefixed variable.
 */
import { isAllowedCurrency, toStripeAmount } from "../src/lib/currency.js";

const MIN_AMOUNT = 1;
const MAX_AMOUNT = 1000;
const PROJECT = "Folio";

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "Content-Type": "application/json" },
  });
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return json({ error: "Stripe is not configured (missing STRIPE_SECRET_KEY)." }, 500);

  let body;
  try {
    body = await req.json();
  } catch (err) {
    return json({ error: "Invalid request body." }, 400);
  }

  /* The browser proposes an amount; the server decides what to charge. */
  const currency = String((body && body.currency) || "usd").toLowerCase();
  if (!isAllowedCurrency(currency)) return json({ error: "Unsupported currency." }, 400);

  const amount = Number(body && body.amount);
  if (!Number.isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    return json({ error: "Amount must be between " + MIN_AMOUNT + " and " + MAX_AMOUNT + "." }, 400);
  }

  const origin = req.headers.get("origin") || "https://" + (req.headers.get("host") || "localhost:5173");

  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("submit_type", "donate");
  form.set("line_items[0][quantity]", "1");
  form.set("line_items[0][price_data][currency]", currency);
  form.set("line_items[0][price_data][unit_amount]", String(toStripeAmount(amount, currency)));
  form.set("line_items[0][price_data][product_data][name]", "Coffee for " + PROJECT);
  form.set("line_items[0][price_data][product_data][description]", "Thanks for supporting " + PROJECT + ".");
  form.set("success_url", origin + "/?donation=success");
  form.set("cancel_url", origin + "/?donation=cancelled");

  try {
    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
    });
    const data = await res.json();
    if (!res.ok) return json({ error: (data.error && data.error.message) || "Could not create checkout session." }, 502);
    return json({ url: data.url });
  } catch (err) {
    return json({ error: "Could not reach Stripe." }, 502);
  }
}

export const config = { runtime: "edge" };
