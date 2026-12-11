// Emails customers and the admin about quote events.
// Called by the database (trigger quote_events_notify) with a shared secret, never by browsers.
// Environment: NOTIFY_SECRET, RESEND_API_KEY, MAIL_FROM, ADMIN_EMAIL, SITE_URL.
// Without RESEND_API_KEY it only logs the emails (local development).

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const things = (q) => (q.product === "patch" ? "patches" : "pins"), thing = (q) => (q.product === "patch" ? "patch" : "pin");
const money = (q, n) => (n == null ? "" : `${q.currency === "EUR" ? "€" : "$"}${Number(n).toFixed(2)}`);
const date = (d) => (d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");

function layout(site, title, body, cta) {
  return `<!doctype html><html><body style="margin:0;background:#f7f1e6;font-family:Arial,Helvetica,sans-serif;color:#1c2540">
  <div style="max-width:560px;margin:0 auto;padding:28px 20px">
    <p style="font-weight:bold;font-size:18px;margin:0 0 18px">Noam Lapels</p>
    <div style="background:#fffdf8;border:1px solid #e2d6c0;border-radius:14px;padding:24px">
      <h1 style="font-size:20px;margin:0 0 14px">${esc(title)}</h1>
      ${body}
      ${cta ? `<p style="margin:22px 0 0"><a href="${esc(cta.url)}" style="display:inline-block;background:#c8352e;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">${esc(cta.label)}</a></p>` : ""}
    </div>
    <p style="font-size:12px;color:#5b6075;margin:16px 4px 0">We reply Sunday to Thursday, Israel time (closed Friday and Saturday for Shabbat).<br>
    <a href="${esc(site)}/en/" style="color:#5b6075">advachievement.com/en</a></p>
  </div></body></html>`;
}

const p = (t) => `<p style="margin:0 0 10px;line-height:1.5">${t}</p>`;
const quoteBox = (q) => `<table style="border-collapse:collapse;margin:6px 0 12px;font-size:15px">
  <tr><td style="padding:4px 14px 4px 0;color:#5b6075">Quantity</td><td><b>${esc(q.quantity)} ${things(q)}</b></td></tr>
  ${q.quote_total != null ? `<tr><td style="padding:4px 14px 4px 0;color:#5b6075">Total</td><td><b>${money(q, q.quote_total)}</b> (${money(q, q.quote_unit)} per ${thing(q)})</td></tr>` : ""}
  ${q.quote_valid_until ? `<tr><td style="padding:4px 14px 4px 0;color:#5b6075">Valid until</td><td>${date(q.quote_valid_until)}</td></tr>` : ""}
  <tr><td style="padding:4px 14px 4px 0;color:#5b6075">Delivery</td><td>${esc(q.city)}, ${esc(q.country)}, all duties paid</td></tr></table>`;
const said = (m) => (m ? `<blockquote style="margin:10px 0;padding:10px 14px;background:#f7f1e6;border-radius:10px;white-space:pre-wrap">${esc(m)}</blockquote>` : "");

// Returns the emails to send for one timeline event
export function buildEmails({ event, quote: q }, env) {
  const site = env.SITE_URL || "https://www.advachievement.com";
  const account = `${site}/en/account/#q=${q.id}`;
  const admin = `${site}/en/admin/#q=${q.id}`;
  const ref = `#${q.ref}`;
  const toCustomer = (subject, title, body, cta) => ({ to: q.email, subject, html: layout(site, title, body, cta) });
  const toAdmin = (subject, title, body) => env.ADMIN_EMAIL ? { to: env.ADMIN_EMAIL, subject, html: layout(site, title, body, { url: admin, label: "Open in admin" }) } : null;
  const out = [];
  const s = event.status;

  if (!s && event.actor === "admin" && event.message) {
    out.push(toCustomer(`New message about your quote ${ref}`, "We sent you a message", said(event.message), { url: account, label: "View your quote" }));
  } else if (s === "requested") {
    out.push(toCustomer(`We've got your quote request ${ref}`, `Thanks, ${q.name.split(" ")[0]}!`,
      p(`We've received your request for <b>${esc(q.quantity)} ${things(q)}</b>. We'll email your official quote and a design mockup within about 1 business day.`) +
      p("There's nothing to pay at this stage."), { url: account, label: "Track your request" }));
    out.push(toAdmin(`New quote request ${ref}: ${q.quantity} ${things(q)} to ${q.country}`, `New quote request ${ref}`,
      p(`<b>${esc(q.name)}</b>${q.organization ? ` (${esc(q.organization)})` : ""}, ${esc(q.email)}${q.phone ? `, ${esc(q.phone)}` : ""}`) +
      p(`${esc(q.quantity)} ${things(q)} · ${esc(q.size)} · ${q.enamel ? esc(q.enamel) + " · " : ""}${esc(q.finish)} · ${esc(q.back)}`) +
      p(`Design: ${q.design_mode === "upload" ? "artwork uploaded" : "design it for me"}. Estimate: ${q.estimate_total != null ? money(q, q.estimate_total) : "none, price it yourself"}.`) +
      p(`Deliver to ${esc(q.city)}, ${esc(q.postal_code)}, ${esc(q.country)}.`) +
      said(q.description) + said(q.notes)));
  } else if (s === "quoted") {
    out.push(toCustomer(`Your quote ${ref} is ready`, "Your quote and design are ready",
      quoteBox(q) + said(event.message) + p("Have a look at the mockup, then approve it or ask for changes."), { url: account, label: "See your quote" }));
  } else if (s === "changes_requested") {
    out.push(toAdmin(`Changes requested on ${ref}`, `${q.name} asked for changes on ${ref}`, said(event.message)));
  } else if (s === "approved") {
    out.push(toCustomer(`You approved quote ${ref}`, "Thank you for approving!",
      quoteBox(q) + p(env.PAYPAL_CLIENT_ID ? "You can pay securely on your quote page, with PayPal or a debit or credit card. Production starts once payment is received."
        : q.payment_url ? "You can pay now with the button below. Production starts once payment is received."
        : "We'll send your secure payment link shortly. Production starts once payment is received."),
      env.PAYPAL_CLIENT_ID ? { url: account, label: "Pay now" } : q.payment_url ? { url: q.payment_url, label: "Pay now" } : { url: account, label: "View your order" }));
    out.push(toAdmin(`Quote ${ref} approved: ${money(q, q.quote_total)}`, `${q.name} approved ${ref}`,
      quoteBox(q) + p(env.PAYPAL_CLIENT_ID ? "The customer can now pay online. You'll get an email when the payment arrives."
        : q.payment_url ? "A payment link is on the quote." : "Add a payment link in the admin page.")));
  } else if (s === "expired") {
    out.push(toCustomer(`Your quote ${ref} has expired`, "Your quote has expired",
      p("Prices and shipping costs change, so quotes are valid for 30 days. Ask for an updated quote and we'll send a new one."), { url: account, label: "Ask for an updated quote" }));
  } else if (s === "cancelled") {
    if (event.actor === "customer") out.push(toAdmin(`Quote ${ref} cancelled by the customer`, `${q.name} cancelled ${ref}`, said(event.message)));
    else out.push(toCustomer(`Your quote ${ref} was cancelled`, "Your quote was cancelled", said(event.message), { url: account, label: "View details" }));
  } else if (s === "paid") {
    const byPayPal = event.actor === "system" && q.payment_method === "paypal";
    out.push(toCustomer(`Payment received for ${ref}`, "Payment received, thank you!",
      quoteBox(q) + (byPayPal ? p(`We received <b>${money(q, q.paid_amount ?? q.quote_total)}</b> by PayPal. PayPal also emails you a receipt.`) : said(event.message)) +
      p(`Your ${things(q)} are going into production. We'll update you at each step.`), { url: account, label: "Track your order" }));
    if (byPayPal) out.push(toAdmin(`Paid: ${ref} ${money(q, q.paid_amount ?? q.quote_total)} by PayPal`, `${q.name} paid ${ref}`,
      quoteBox(q) + p(`PayPal capture: ${esc(q.paypal_capture_id || "")}`) + p("Next: start production and set the status to In production.")));
  } else if (s === "in_production") {
    out.push(toCustomer(`Your ${things(q)} are in production ${ref}`, `Your ${things(q)} are being made`, said(event.message) + p("Production and delivery take about a month from payment. We'll email you when they ship."), { url: account, label: "Track your order" }));
  } else if (s === "shipped") {
    out.push(toCustomer(`Your ${things(q)} have shipped ${ref}`, `Your ${things(q)} are on their way!`,
      p(`Carrier: <b>${esc(q.carrier || "")}</b>${q.tracking_number ? `, tracking number <b>${esc(q.tracking_number)}</b>` : ""}.`) +
      said(event.message) + p("All import taxes and duties are already paid, so there's nothing to pay on delivery."),
      q.tracking_url ? { url: q.tracking_url, label: "Track your package" } : { url: account, label: "Track your order" }));
  } else if (s === "delivered") {
    out.push(toCustomer(`Delivered: your ${things(q)} ${ref}`, `Your ${things(q)} have arrived`, said(event.message) + p(`We hope your group loves them. A photo of the ${things(q)} being worn would make our day!`), { url: account, label: "View your order" }));
  }
  return out.filter(Boolean);
}

async function send(mail, env) {
  if (!env.RESEND_API_KEY) { console.log(`[dry-run] to=${mail.to} subject=${mail.subject}`); return { dryRun: true }; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM || "Noam Lapels <quotes@advachievement.com>", to: [mail.to], subject: mail.subject, html: mail.html,
      reply_to: env.ADMIN_EMAIL || undefined })
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
  return r.json();
}

// Forward the same event to the Lapel app server (owner's phone app: notifications and the international tab).
// Optional: skipped when LAPEL_WEBHOOK_URL or LAPEL_WEBHOOK_SECRET is not set. Never throws, so emails are unaffected.
export async function forwardToApp(rawBody, env) {
  if (!env.LAPEL_WEBHOOK_URL || !env.LAPEL_WEBHOOK_SECRET) return { skipped: true };
  try {
    const r = await fetch(env.LAPEL_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-lapel-secret": env.LAPEL_WEBHOOK_SECRET },
      body: rawBody,
      signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) console.error(`Lapel app webhook ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return { ok: r.ok, status: r.status };
  } catch (err) {
    console.error("Lapel app webhook failed:", err.message);
    return { ok: false };
  }
}

export default async (req) => {
  const env = process.env;
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!env.NOTIFY_SECRET || req.headers.get("x-notify-secret") !== env.NOTIFY_SECRET) return new Response("Forbidden", { status: 403 });
  const raw = await req.text();
  let payload;
  try { payload = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400 }); }
  if (!payload?.event || !payload?.quote) return new Response("Missing event", { status: 400 });
  const mails = buildEmails(payload, env);
  const [results, app] = await Promise.all([Promise.allSettled(mails.map((m) => send(m, env))), forwardToApp(raw, env)]);
  const failed = results.filter((r) => r.status === "rejected").map((r) => String(r.reason));
  if (failed.length) console.error("notify failures", failed);
  return Response.json({ sent: mails.length - failed.length, failed: failed.length, app: app.skipped ? "skipped" : app.ok ? "ok" : "failed" });
};
