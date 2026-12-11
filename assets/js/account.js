// ===== /en/account/: sign in, request a quote, follow it, approve or ask for changes =====
(function () {
  const { client, esc, STATUS, chip, money, day, renderSignIn } = window.SB;
  const R = window.SITE.regions;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const MAX_MB = 10;
  let user = null;

  document.querySelectorAll("[data-year]").forEach((el) => (el.textContent = new Date().getFullYear()));

  const show = (name) => $$("[data-view]").forEach((v) => (v.hidden = v.dataset.view !== name));
  const flash = (el, text, ok) => { el.textContent = text; el.classList.toggle("ok", !!ok); };

  // ---------- Routing ----------
  async function route() {
    if (!user) {
      show("signin");
      renderSignIn($('[data-view="signin"]'), {
        title: "Sign in to request your quote",
        intro: "Enter your email and we'll send you a sign-in link. No password needed. Your account keeps your quotes, mockups and order status in one place.",
        redirect: "/en/account/" + (location.hash ? "?next=" + encodeURIComponent(location.hash) : "")
      });
      return;
    }
    const h = location.hash;
    if (h.startsWith("#q=")) return showDetail(h.slice(3));
    if (h.startsWith("#new")) return showNew();
    return showHome();
  }

  // ---------- List ----------
  async function showHome() {
    show("home");
    const list = $("[data-list]");
    list.innerHTML = `<p class="muted">Loading…</p>`;
    const { data, error } = await client.from("quotes").select("id, ref, created_at, status, product, quantity, currency, estimate_total, quote_total, country").order("created_at", { ascending: false });
    if (error) { list.innerHTML = `<p class="form-msg">${esc(error.message)}</p>`; return; }
    if (!data.length) {
      list.innerHTML = `<div class="card empty"><p>You don't have any quotes yet.</p><p class="muted">Request one in about two minutes: tell us the quantity, upload your artwork or describe your idea, and where to send the pins.</p></div>`;
      return;
    }
    list.innerHTML = data.map((q) => `
      <a class="quote-row card" href="#q=${q.id}">
        <span class="qr-main"><b>#${esc(q.ref)}</b> · ${esc(q.quantity)} ${things(q)} to ${esc(q.country)}<small>${day(q.created_at)}</small></span>
        <span class="qr-side">${chip(q.status)}<small>${q.quote_total != null ? money(q, q.quote_total) : "Estimate " + money(q, q.estimate_total)}</small></span>
      </a>`).join("");
  }

  const things = (q) => (q.product === "patch" ? "patches" : "pins"), thing = (q) => (q.product === "patch" ? "patch" : "pin");

  // ---------- New request ----------
  const form = $("#quote-form");
  const fQty = $("#f-qty"), fCountry = $("#f-country"), summary = $("#quote-summary"), msg = $(".form-msg", form);
  const regionOf = () => { const o = fCountry.selectedOptions[0]; return o && o.value ? o.closest("optgroup").dataset.region : null; };
  const rowFor = (r, q) => r.rows.find((x) => q >= x.from && (x.to === null || q <= x.to));
  const fmt = (r, n) => r.currency + n.toLocaleString(r.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const isPatch = () => form.product.value === "patch";
  function estimate() {
    const q = parseInt(fQty.value, 10), reg = regionOf();
    if (isPatch()) {
      if (!q || q < 20) return { html: "Minimum 20 patches" };
      return { html: "Patches are priced by size and type. Your quote arrives within about 1 business day.", currency: reg === "eu" ? "EUR" : "USD" };
    }
    if (!q || q < 20) return { html: "Minimum 20 pins" };
    if (!reg) return { html: "Choose your country to see the estimate." };
    if (reg === "other") return { html: "Shipping to this country is quoted separately. Send your request and we'll price it.", currency: "USD" };
    const r = R[reg], row = rowFor(r, q);
    return { html: `<strong>${fmt(r, q * row.price)}</strong> estimated total · ${fmt(r, row.price)} per pin`, unit: row.price, total: Math.round(q * row.price * 100) / 100, currency: r.code };
  }
  const syncSummary = () => (summary.innerHTML = estimate().html);
  fQty.addEventListener("input", syncSummary);
  fCountry.addEventListener("change", syncSummary);

  const file = $("#f-artwork"), desc = $("#f-describe");
  const syncDesign = () => {
    const upload = form.design.value === "upload";
    $("#upload-box").hidden = !upload;
    file.required = upload; desc.required = !upload;
    $("#describe-label").textContent = upload ? "Anything we should know about the artwork? (optional)" : `Describe your ${isPatch() ? "patch" : "pin"}: symbol, name, colors, text`;
  };
  $$('input[name="design"]', form).forEach((r) => r.addEventListener("change", syncDesign));
  const syncProduct = () => {
    $("#patch-opts").hidden = !isPatch(); $("#pin-opts").hidden = isPatch();
    syncDesign(); syncSummary();
  };
  $$('input[name="product"]', form).forEach((r) => r.addEventListener("change", syncProduct));
  file.addEventListener("change", () => {
    const f = file.files[0];
    file.setCustomValidity(f && f.size > MAX_MB * 1024 * 1024 ? `Please choose a file under ${MAX_MB} MB.` : "");
  });

  function showNew() {
    show("new");
    form.email.value = user.email;
    // Carry the quantity and region chosen in the public calculator
    const p = new URLSearchParams(location.hash.split("?")[1] || "");
    if (+p.get("qty") >= 20) fQty.value = +p.get("qty");
    if (p.get("product") === "patch") form.product.value = "patch";
    syncProduct();
    window.scrollTo(0, 0);
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const btn = $("button[type=submit]", form); btn.disabled = true; btn.textContent = "Sending…"; flash(msg, "");
    try {
      const est = estimate(), reg = regionOf();
      let artwork_path = null;
      if (form.design.value === "upload" && file.files[0]) {
        const f = file.files[0];
        const safe = f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").slice(-80);
        artwork_path = `${user.id}/${Date.now()}-${safe}`;
        const up = await client.storage.from("artwork").upload(artwork_path, f, { contentType: f.type || "application/octet-stream" });
        if (up.error) throw new Error("Artwork upload failed: " + up.error.message);
      }
      const v = (n) => (form[n].value || "").trim() || null;
      const row = {
        region: reg, currency: est.currency || (reg === "eu" ? "EUR" : "USD"), quantity: parseInt(fQty.value, 10),
        product: isPatch() ? "patch" : "pin",
        ...(isPatch()
          ? { size: v("patch_size"), enamel: null, finish: v("patch_type"), back: v("patch_back") }
          : { size: v("size"), enamel: v("enamel"), finish: v("finish"), back: v("back") }),
        design_mode: form.design.value, description: v("description"), artwork_path,
        estimate_unit: est.unit ?? null, estimate_total: est.total ?? null,
        name: v("name"), email: user.email, organization: v("organization"), phone: v("phone"),
        address: v("address"), address2: v("address2"), city: v("city"), state: v("state"),
        postal_code: v("postal_code"), country: v("country"), notes: v("notes")
      };
      const { data, error } = await client.from("quotes").insert(row).select("id").single();
      if (error) throw error;
      form.reset(); syncProduct();
      location.hash = `#q=${data.id}&sent=1`;
    } catch (err) {
      flash(msg, err.message || String(err));
    } finally {
      btn.disabled = false; btn.textContent = "Send my quote request";
    }
  });

  // ---------- One quote ----------
  const STEPS = [["requested", "Requested"], ["quoted", "Quote ready"], ["approved", "Approved"], ["paid", "Paid"], ["in_production", "In production"], ["shipped", "Shipped"], ["delivered", "Delivered"]];
  const stepIndex = (s) => ({ changes_requested: 1, expired: 1 })[s] ?? STEPS.findIndex(([k]) => k === s);

  async function signed(bucket, path) {
    if (!path) return null;
    const { data } = await client.storage.from(bucket).createSignedUrl(path, 3600);
    return data?.signedUrl || null;
  }

  async function showDetail(arg) {
    show("detail");
    const [id, extra] = arg.split("&");
    const box = $("[data-detail]");
    box.innerHTML = `<p class="muted">Loading…</p>`;
    const [{ data: q, error }, { data: events }] = await Promise.all([
      client.from("quotes").select("*").eq("id", id).maybeSingle(),
      client.from("quote_events").select("*").eq("quote_id", id).order("created_at")
    ]);
    if (error || !q) { box.innerHTML = `<p class="form-msg">We couldn't find this quote.</p>`; return; }
    const [mockUrl, artUrl] = await Promise.all([signed("mockups", q.mockup_path), signed("artwork", q.artwork_path)]);
    const i = stepIndex(q.status), stopped = ["cancelled", "expired"].includes(q.status);
    const expiredSoon = q.status === "quoted" && q.quote_valid_until && new Date(q.quote_valid_until + "T23:59:59") < new Date();

    box.innerHTML = `
      ${extra === "paid=1" ? `<div class="notice ok">Payment received, thank you! We've emailed you a confirmation, and your ${things(q)} are going into production.</div>` : ""}
      ${extra === "sent=1" ? `<div class="notice ok">Your request was sent. We've emailed you a confirmation, and we'll send your quote within about 1 business day.</div>` : ""}
      <div class="detail-head">
        <div><p class="eyebrow">Quote #${esc(q.ref)}</p><h1>${esc(q.quantity)} ${things(q)} to ${esc(q.city)}, ${esc(q.country)}</h1><p class="muted">Requested ${day(q.created_at)}</p></div>
        <div>${chip(q.status)}</div>
      </div>
      <p class="status-text">${esc(STATUS[q.status]?.text || "")}</p>
      ${stopped ? "" : `<ol class="progress">${STEPS.map(([k, l], n) => `<li class="${n < i ? "done" : n === i ? "now" : ""}">${l}</li>`).join("")}</ol>`}

      ${q.quote_total != null ? `
      <div class="card panel">
        <h2>Your official quote</h2>
        <div class="quote-grid">
          <div>
            <p class="big-price">${money(q, q.quote_total)}</p>
            <p class="muted">${money(q, q.quote_unit)} per ${thing(q)} · ${esc(q.quantity)} ${things(q)} · ${esc(q.currency)}</p>
            <p>Includes your design and one mold, air delivery to your address, and all import taxes and duties. Nothing to pay on delivery.</p>
            ${q.quote_valid_until ? `<p class="muted">Valid until ${day(q.quote_valid_until)}.</p>` : ""}
          </div>
          ${mockUrl ? `<a class="mockup" href="${esc(mockUrl)}" target="_blank" rel="noopener"><img src="${esc(mockUrl)}" alt="Design mockup for quote #${esc(q.ref)}"><span>Open the mockup full size</span></a>` : ""}
        </div>
        ${q.status === "quoted" && !expiredSoon ? `
        <div class="actions">
          <div class="step-confirm" data-step="approve">
            <button class="btn" type="button" data-ask>Approve quote and design</button>
            <div class="confirm" hidden><p>Approve ${money(q, q.quote_total)} for ${esc(q.quantity)} ${things(q)}, with this design? Next, you'll pay once, in full, and production starts.</p>
              <button class="btn" type="button" data-do="approve">Yes, approve</button> <button class="btn btn-ghost" type="button" data-cancel>Not yet</button></div>
          </div>
          <button class="btn btn-ghost" type="button" data-open="changes">Ask for changes</button>
        </div>` : ""}
        ${expiredSoon ? `<div class="notice">This quote's validity date has passed. Ask for changes to get an updated quote.</div>` : ""}
      </div>` : ""}

      ${["quoted", "expired"].includes(q.status) ? `
      <form class="card panel changes" data-form="changes" ${q.status === "expired" || expiredSoon ? "" : "hidden"}>
        <h2>${q.status === "expired" || expiredSoon ? "Ask for an updated quote" : "What should we change?"}</h2>
        <label>Your message <textarea name="message" rows="4" required maxlength="4000" placeholder="For example: make the text bigger, use silver instead of gold, change the quantity to 120…"></textarea></label>
        <button class="btn" type="submit">Send</button>
      </form>` : ""}

      ${q.status === "approved" ? `
      <div class="card panel pay">
        <h2>Payment</h2>
        <p>Pay <b>${money(q, q.quote_total)}</b> securely with PayPal or a debit or credit card. Production starts once payment is received.</p>
        <div id="paypal-box" class="paypal-box"><p class="muted">Loading secure payment…</p></div>
        <p class="form-msg pay-msg" role="status"></p>
        <p class="muted">For larger orders you can pay by bank transfer. Message us and we'll send the details.</p>
      </div>` : ""}

      ${q.paid_at ? `
      <div class="card panel">
        <h2>Payment received</h2>
        <p>${money(q, q.paid_amount ?? q.quote_total)} ${q.payment_method === "paypal" ? "paid by PayPal" : "received"} on ${day(q.paid_at)}. Thank you!</p>
      </div>` : ""}

      ${q.tracking_number || q.tracking_url ? `
      <div class="card panel">
        <h2>Delivery</h2>
        <p>${esc(q.carrier || "Carrier")}${q.tracking_number ? `: <b>${esc(q.tracking_number)}</b>` : ""}</p>
        ${q.tracking_url ? `<p><a class="btn" href="${esc(q.tracking_url)}" target="_blank" rel="noopener">Track your package</a></p>` : ""}
      </div>` : ""}

      <div class="card panel">
        <h2>Your request</h2>
        <dl class="facts">
          <dt>${q.product === "patch" ? "Patch" : "Pin"}</dt><dd>${esc([q.size, q.enamel, q.finish, q.back].filter(Boolean).join(" · "))}</dd>
          <dt>Design</dt><dd>${q.design_mode === "upload" ? (artUrl ? `<a href="${esc(artUrl)}" target="_blank" rel="noopener">Your artwork file</a>` : "Artwork uploaded") : "Design it for me (free)"}</dd>
          ${q.description ? `<dt>Description</dt><dd class="pre">${esc(q.description)}</dd>` : ""}
          <dt>Estimate</dt><dd>${q.estimate_total != null ? money(q, q.estimate_total) : "In your official quote"}</dd>
          <dt>Deliver to</dt><dd>${esc(q.name)}${q.organization ? `, ${esc(q.organization)}` : ""}<br>${esc(q.address)}${q.address2 ? `, ${esc(q.address2)}` : ""}<br>${esc(q.city)}${q.state ? `, ${esc(q.state)}` : ""} ${esc(q.postal_code)}<br>${esc(q.country)}</dd>
          ${q.notes ? `<dt>Notes</dt><dd class="pre">${esc(q.notes)}</dd>` : ""}
        </dl>
      </div>

      <div class="card panel">
        <h2>Timeline</h2>
        <ul class="timeline">${(events || []).map((e) => `
          <li><span class="t-date">${day(e.created_at)}</span>
            <span>${e.status ? `<b>${esc(STATUS[e.status]?.label || e.status)}</b>` : `<b>${e.actor === "admin" ? "Message from Noam Lapels" : "Your message"}</b>`}
            ${e.message ? `<span class="pre t-msg">${esc(e.message)}</span>` : ""}</span></li>`).join("")}
        </ul>
      </div>

      ${["requested", "quoted", "changes_requested", "expired"].includes(q.status) ? `
      <div class="step-confirm danger-zone" data-step="cancel">
        <button class="linkish" type="button" data-ask>Cancel this request</button>
        <div class="confirm" hidden><p>Cancel quote #${esc(q.ref)}? You can always request a new one.</p>
          <button class="btn" type="button" data-do="cancel">Yes, cancel it</button> <button class="btn btn-ghost" type="button" data-cancel>Keep it</button></div>
      </div>` : ""}
      <p class="form-msg detail-msg" role="status"></p>`;

    const dmsg = $(".detail-msg", box);
    $$(".step-confirm", box).forEach((s) => {
      $("[data-ask]", s).addEventListener("click", () => { $(".confirm", s).hidden = false; $("[data-ask]", s).hidden = true; });
      $("[data-cancel]", s).addEventListener("click", () => { $(".confirm", s).hidden = true; $("[data-ask]", s).hidden = false; });
    });
    const run = async (fn, args, button) => {
      button.disabled = true; flash(dmsg, "");
      const { error } = await client.rpc(fn, args);
      button.disabled = false;
      if (error) { flash(dmsg, error.message); return; }
      location.hash = `#q=${q.id}`; showDetail(q.id);
    };
    $$("[data-do]", box).forEach((b) => b.addEventListener("click", () =>
      b.dataset.do === "approve" ? run("approve_quote", { p_id: q.id }, b) : run("cancel_quote", { p_id: q.id }, b)));
    const openChanges = $("[data-open=changes]", box), fChanges = $("[data-form=changes]", box);
    if (openChanges) openChanges.addEventListener("click", () => { fChanges.hidden = false; fChanges.message.focus(); });
    if (fChanges) fChanges.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!fChanges.checkValidity()) { fChanges.reportValidity(); return; }
      run("request_changes", { p_id: q.id, p_message: fChanges.message.value }, $("button", fChanges));
    });
    window.scrollTo(0, 0);
    if (q.status === "approved") setupPayPal(q);
  }

  // ---------- Embedded PayPal (stage 3) ----------
  // The server function creates the PayPal order from the official quote total and confirms the capture.
  async function payApi(body) {
    const { data } = await client.auth.getSession();
    try {
      const r = await fetch("/.netlify/functions/paypal", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token || ""}` },
        body: JSON.stringify(body)
      });
      return { httpOk: r.ok, ...(await r.json().catch(() => ({}))) };
    } catch (e) { return { error: "Network problem. Please check your connection and try again." }; }
  }
  let ppConfig = null;
  async function paypalConfig() {
    if (ppConfig) return ppConfig;
    try { const r = await fetch("/.netlify/functions/paypal"); ppConfig = r.ok ? await r.json() : { enabled: false }; }
    catch (e) { ppConfig = { enabled: false }; }
    return ppConfig;
  }
  let sdk = { key: "", promise: null };
  function loadSdk(clientId, currency) {
    const key = clientId + currency;
    if (sdk.key === key) return sdk.promise;
    document.querySelectorAll("script[data-pp-sdk]").forEach((s) => s.remove());
    delete window.paypal;
    sdk = { key, promise: new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=${currency}&intent=capture&components=buttons&enable-funding=card&disable-funding=paylater,venmo`;
      s.dataset.ppSdk = "1";
      s.onload = () => resolve(window.paypal);
      s.onerror = () => { sdk = { key: "", promise: null }; reject(new Error("PayPal could not load")); };
      document.head.appendChild(s);
    }) };
    return sdk.promise;
  }

  async function setupPayPal(q) {
    const box = $("#paypal-box"), msg = $(".pay-msg");
    if (!box) return;
    const gone = () => !document.body.contains(box);
    const cfg = await paypalConfig();
    if (gone()) return;
    if (!cfg.enabled) {
      box.innerHTML = q.payment_url
        ? `<p><a class="btn" href="${esc(q.payment_url)}" target="_blank" rel="noopener">Pay ${money(q, q.quote_total)} now</a></p>`
        : `<p>We're preparing your secure payment link and will email it to you shortly.</p>`;
      return;
    }
    // A payment approved earlier but not confirmed (for example, the window was closed): finish it now
    if (q.paypal_order_id) {
      const r = await payApi({ action: "capture", quote_id: q.id, order_id: q.paypal_order_id });
      if (r.status === "paid") { location.hash = `#q=${q.id}&paid=1`; return; }
      if (gone()) return;
    }
    let paypal;
    try { paypal = await loadSdk(cfg.clientId, q.currency); }
    catch (e) { if (!gone()) box.innerHTML = `<p>PayPal could not load. Please refresh the page, or message us and we'll send a payment link.</p>`; return; }
    if (gone()) return;
    box.innerHTML = cfg.env === "sandbox" ? `<p class="notice">Test mode: no real money is charged.</p>` : "";
    paypal.Buttons({
      style: { layout: "vertical", shape: "pill", label: "pay", height: 45 },
      createOrder: async () => {
        flash(msg, "");
        const r = await payApi({ action: "create", quote_id: q.id });
        if (!r.id) { flash(msg, r.error || "We couldn't start the payment. Please try again."); throw new Error(r.error || "create failed"); }
        return r.id;
      },
      onApprove: async (data, actions) => {
        box.classList.add("busy"); flash(msg, "Confirming your payment…", true);
        const r = await payApi({ action: "capture", quote_id: q.id, order_id: data.orderID });
        box.classList.remove("busy");
        if (r.status === "paid") { location.hash = `#q=${q.id}&paid=1`; return; }
        if (r.status === "declined") { flash(msg, r.error); return actions.restart(); }
        flash(msg, r.error || "Something went wrong while confirming. If you were charged, we'll see it and update your order.");
      },
      onCancel: () => flash(msg, "Payment cancelled. You can try again whenever you're ready."),
      onError: () => { if (!msg.textContent) flash(msg, "PayPal had a problem. Please try again, or message us."); }
    }).render(box).catch(() => { if (!gone()) flash(msg, "PayPal could not load. Please refresh the page."); });
  }

  // ---------- Session ----------
  $$(".back").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); location.hash = ""; }));
  $(".signout").addEventListener("click", async () => { await client.auth.signOut(); location.hash = ""; });
  window.addEventListener("hashchange", route);

  function setUser(u) {
    user = u;
    $(".who").hidden = !u; $(".signout").hidden = !u;
    $(".who").textContent = u ? u.email : "";
  }

  // After a sign-in link: go where the visitor was heading (?next=#new...), once the session is read from the URL
  let next = new URLSearchParams(location.search).get("next");

  if (!client) { setUser(null); route(); return; }
  let started = false;
  client.auth.onAuthStateChange((_event, session) => {
    const was = user?.id;
    setUser(session?.user || null);
    if (user && next && next.startsWith("#")) { history.replaceState(null, "", location.pathname + next); next = null; }
    if (!started || was !== user?.id) { started = true; setTimeout(route, 0); }
  });
})();
