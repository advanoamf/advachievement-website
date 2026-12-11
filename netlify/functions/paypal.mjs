// Embedded PayPal checkout for approved quotes.
//   GET                                   -> { enabled, clientId, env }   (public config for the PayPal buttons)
//   POST { action: "create",  quote_id }  -> { id }                       (PayPal order for the official quote total)
//   POST { action: "capture", quote_id, order_id } -> { status }          (capture, verify, mark the quote as paid)
// The customer's Supabase session token must be sent as "Authorization: Bearer ...".
// The amount always comes from the database, never from the browser.
//
// Env: PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_ENV ("sandbox" | "live"), NOTIFY_SECRET (server secret,
// also stored in Supabase Vault as notify_secret). Optional for local tests: PAYPAL_API_BASE, SUPABASE_URL,
// SUPABASE_PUBLISHABLE_KEY.

const DEFAULT_SUPABASE_URL = "https://obtrxwpjyoycctkgpkei.supabase.co";
const DEFAULT_PUBLISHABLE_KEY = "sb_publishable_IquucTwO0G8TnCzIo06HNQ_ekpSmkkZ";

const json = (body, status = 200) => Response.json(body, { status });

function cfg(env) {
  const live = env.PAYPAL_ENV === "live";
  return {
    enabled: !!(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.NOTIFY_SECRET),
    clientId: env.PAYPAL_CLIENT_ID,
    secret: env.PAYPAL_CLIENT_SECRET,
    env: live ? "live" : "sandbox",
    api: env.PAYPAL_API_BASE || (live ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com"),
    sbUrl: env.SUPABASE_URL || DEFAULT_SUPABASE_URL,
    sbKey: env.SUPABASE_PUBLISHABLE_KEY || DEFAULT_PUBLISHABLE_KEY,
    serverSecret: env.NOTIFY_SECRET
  };
}

// Database functions run as the signed-in customer, plus the server secret
async function rpc(c, token, fn, args) {
  const r = await fetch(`${c.sbUrl}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: c.sbKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...args, p_secret: c.serverSecret })
  });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(body?.message || `Database error ${r.status}`), { http: r.status === 401 ? 401 : 400 });
  return body;
}

async function paypalToken(c) {
  const r = await fetch(`${c.api}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${c.clientId}:${c.secret}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials"
  });
  if (!r.ok) throw new Error(`PayPal auth failed (${r.status})`);
  return (await r.json()).access_token;
}

async function paypal(c, method, path, body, extraHeaders = {}) {
  const token = await paypalToken(c);
  const r = await fetch(`${c.api}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation", ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

const issue = (data) => data?.details?.[0]?.issue || data?.name || "";

async function getQuote(c, token, quoteId) {
  const rows = await rpc(c, token, "payment_quote", { p_id: quoteId });
  const q = Array.isArray(rows) ? rows[0] : rows;
  if (!q) throw Object.assign(new Error("Quote not found"), { http: 404 });
  return q;
}

async function createOrder(c, token, quoteId) {
  const q = await getQuote(c, token, quoteId);
  if (q.status !== "approved") return json({ error: "This quote is not waiting for payment." }, 409);
  if (!(Number(q.quote_total) > 0)) return json({ error: "This quote has no price yet." }, 409);
  const value = Number(q.quote_total).toFixed(2);
  const r = await paypal(c, "POST", "/v2/checkout/orders", {
    intent: "CAPTURE",
    purchase_units: [{
      reference_id: q.id,
      custom_id: q.id,
      invoice_id: `NL-${q.ref}-${Date.now().toString(36)}`,
      description: `${q.quantity} custom ${q.product === "patch" ? "patches" : "enamel pins"}, quote #${q.ref}`.slice(0, 127),
      amount: { currency_code: q.currency, value }
    }],
    payment_source: {
      paypal: { experience_context: { brand_name: "Noam Lapels", shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW" } }
    }
  });
  if (!r.ok) { console.error("create order failed", r.status, JSON.stringify(r.data)); return json({ error: "PayPal could not start the payment. Please try again." }, 502); }
  await rpc(c, token, "payment_set_order", { p_id: q.id, p_order_id: r.data.id });
  return json({ id: r.data.id });
}

async function captureOrder(c, token, quoteId, orderId) {
  const q = await getQuote(c, token, quoteId);
  if (q.status === "paid" && q.paypal_order_id === orderId) return json({ status: "paid" });
  if (!orderId || q.paypal_order_id !== orderId) return json({ error: "This payment does not belong to this quote." }, 409);

  let r = await paypal(c, "POST", `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {}, { "PayPal-Request-Id": `capture-${orderId}` });
  if (!r.ok && issue(r.data) === "ORDER_ALREADY_CAPTURED") r = await paypal(c, "GET", `/v2/checkout/orders/${encodeURIComponent(orderId)}`);
  if (!r.ok) {
    const why = issue(r.data);
    if (why === "INSTRUMENT_DECLINED") return json({ status: "declined", error: "The payment method was declined. Please try another card or account." }, 402);
    if (why === "ORDER_NOT_APPROVED") return json({ status: "not_approved" }, 409);
    console.error("capture failed", r.status, JSON.stringify(r.data));
    return json({ error: "PayPal could not complete the payment. You have not been charged." }, 502);
  }

  const unit = r.data.purchase_units?.[0];
  const cap = unit?.payments?.captures?.[0];
  if (r.data.status !== "COMPLETED" || !cap) return json({ status: "pending", error: "PayPal is still processing this payment. We'll update your order once it completes." }, 202);
  if (cap.status !== "COMPLETED") return json({ status: "pending", error: "PayPal is reviewing this payment. We'll update your order once it completes." }, 202);
  if ((cap.custom_id || unit.custom_id) !== q.id) { console.error("custom_id mismatch", orderId, q.id); return json({ error: "Payment does not match this quote." }, 409); }

  await rpc(c, token, "payment_record", {
    p_id: q.id, p_order_id: orderId, p_capture_id: cap.id,
    p_amount: Number(cap.amount.value), p_currency: cap.amount.currency_code
  });
  return json({ status: "paid" });
}

export default async (req) => {
  const c = cfg(process.env);
  if (req.method === "GET") return json(c.enabled ? { enabled: true, clientId: c.clientId, env: c.env } : { enabled: false });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!c.enabled) return json({ error: "Online payment is not available yet." }, 503);

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in again." }, 401);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const quoteId = String(body?.quote_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(quoteId)) return json({ error: "Bad request" }, 400);

  try {
    if (body.action === "create") return await createOrder(c, token, quoteId);
    if (body.action === "capture") return await captureOrder(c, token, quoteId, String(body.order_id || ""));
    return json({ error: "Unknown action" }, 400);
  } catch (err) {
    console.error("paypal function", err.message);
    return json({ error: err.http === 401 ? "Please sign in again." : err.message }, err.http || 500);
  }
};
