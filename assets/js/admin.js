// ===== /en/admin/: list requests, send quotes and mockups, move orders through their statuses =====
(function () {
  const { client, esc, STATUS, chip, money, day, renderSignIn } = window.SB;
  const R = window.SITE.regions;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  let user = null, filter = "open";

  const show = (name) => $$("[data-view]").forEach((v) => (v.hidden = v.dataset.view !== name));
  const FILTERS = [
    ["open", "Needs action", ["requested", "changes_requested", "approved"]],
    ["active", "All active", ["requested", "quoted", "changes_requested", "approved", "paid", "in_production", "shipped"]],
    ["requested", "New", ["requested"]], ["changes_requested", "Changes", ["changes_requested"]],
    ["quoted", "Waiting for customer", ["quoted"]], ["approved", "Awaiting payment", ["approved"]],
    ["production", "Paid / in production", ["paid", "in_production"]], ["shipped", "Shipped", ["shipped"]],
    ["closed", "Delivered / closed", ["delivered", "cancelled", "expired"]]
  ];

  async function route() {
    if (!user) {
      show("signin");
      renderSignIn($('[data-view="signin"]'), { title: "Admin sign-in", intro: "Sign in with your admin email.", redirect: "/en/admin/" });
      return;
    }
    const { data: isAdmin } = await client.rpc("is_admin");
    if (!isAdmin) { show("denied"); return; }
    const h = location.hash;
    if (h.startsWith("#q=")) return showDetail(h.slice(3));
    return showList();
  }

  // ---------- List ----------
  async function showList() {
    show("list");
    const f = FILTERS.find((x) => x[0] === filter);
    $("[data-filters]").innerHTML = FILTERS.map(([k, l]) => `<button class="chip ${k === filter ? "active" : ""}" data-f="${k}" type="button">${l}</button>`).join("");
    $$("[data-f]").forEach((b) => b.addEventListener("click", () => { filter = b.dataset.f; showList(); }));
    const rows = $("[data-rows]");
    rows.innerHTML = `<tr><td colspan="8" class="muted">Loading…</td></tr>`;
    const { data, error } = await client.from("quotes")
      .select("id, ref, created_at, name, organization, product, quantity, country, currency, estimate_total, quote_total, status")
      .in("status", f[2]).order("created_at", { ascending: false }).limit(500);
    if (error) { rows.innerHTML = `<tr><td colspan="8">${esc(error.message)}</td></tr>`; return; }
    rows.innerHTML = data.length ? data.map((q) => `
      <tr data-id="${q.id}" tabindex="0">
        <td><b>#${esc(q.ref)}</b></td><td>${day(q.created_at)}</td>
        <td>${esc(q.name)}${q.organization ? `<small>${esc(q.organization)}</small>` : ""}</td>
        <td>${esc(q.quantity)}${q.product === "patch" ? " <small>patches</small>" : ""}</td><td>${esc(q.country)}</td>
        <td>${money(q, q.estimate_total)}</td><td>${money(q, q.quote_total)}</td><td>${chip(q.status)}</td>
      </tr>`).join("") : `<tr><td colspan="8" class="muted">Nothing here.</td></tr>`;
    $$("tr[data-id]", rows).forEach((tr) => {
      const go = () => (location.hash = "#q=" + tr.dataset.id);
      tr.addEventListener("click", go); tr.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    });
  }

  // ---------- One request ----------
  const plus30 = () => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); };
  const tablePrice = (q) => {
    const r = R[q.region]; if (!r || q.product === "patch") return null;
    return r.rows.find((x) => q.quantity >= x.from && (x.to === null || q.quantity <= x.to))?.price ?? null;
  };
  async function signed(bucket, path) {
    if (!path) return null;
    const { data } = await client.storage.from(bucket).createSignedUrl(path, 3600);
    return data?.signedUrl || null;
  }

  async function showDetail(id) {
    show("detail");
    const box = $("[data-detail]");
    box.innerHTML = `<p class="muted">Loading…</p>`;
    const [{ data: q }, { data: events }] = await Promise.all([
      client.from("quotes").select("*").eq("id", id).maybeSingle(),
      client.from("quote_events").select("*").eq("quote_id", id).order("created_at")
    ]);
    if (!q) { box.innerHTML = `<p class="form-msg">Not found.</p>`; return; }
    const [artUrl, mockUrl] = await Promise.all([signed("artwork", q.artwork_path), signed("mockups", q.mockup_path)]);
    const unit = q.quote_unit ?? tablePrice(q);
    const options = Object.keys(STATUS).map((s) => `<option value="${s}" ${s === q.status ? "selected" : ""}>${esc(STATUS[s].label)}</option>`).join("");

    box.innerHTML = `
      <div class="detail-head">
        <div><p class="eyebrow">#${esc(q.ref)} · received ${day(q.created_at)}</p><h1>${esc(q.name)}${q.organization ? ` · ${esc(q.organization)}` : ""}</h1>
          <p class="muted"><a href="mailto:${esc(q.email)}">${esc(q.email)}</a>${q.phone ? ` · ${esc(q.phone)}` : ""}</p></div>
        <div>${chip(q.status)}</div>
      </div>
      <div class="admin-grid">
        <div>
          <div class="card panel">
            <h2>Request</h2>
            <dl class="facts">
              <dt>Product</dt><dd><b>${q.product === "patch" ? "Uniform patches" : "Enamel pins"}</b></dd>
              <dt>Quantity</dt><dd><b>${esc(q.quantity)}</b> · region ${esc(q.region.toUpperCase())} · ${esc(q.currency)}</dd>
              <dt>${q.product === "patch" ? "Patch" : "Pin"}</dt><dd>${esc([q.size, q.enamel, q.finish, q.back].filter(Boolean).join(" · "))}</dd>
              <dt>Design</dt><dd>${q.design_mode === "upload" ? (artUrl ? `<a href="${esc(artUrl)}" target="_blank" rel="noopener">Download artwork</a>` : "Upload missing") : "Design it for me"}</dd>
              ${q.description ? `<dt>Description</dt><dd class="pre">${esc(q.description)}</dd>` : ""}
              <dt>Estimate</dt><dd>${q.estimate_total != null ? money(q, q.estimate_total) : "None (no price table)"} ${q.estimate_unit != null ? `(${money(q, q.estimate_unit)} each)` : ""}</dd>
              <dt>Address</dt><dd>${esc(q.address)}${q.address2 ? `, ${esc(q.address2)}` : ""}<br>${esc(q.city)}${q.state ? `, ${esc(q.state)}` : ""} ${esc(q.postal_code)}<br><b>${esc(q.country)}</b></dd>
              ${q.notes ? `<dt>Notes</dt><dd class="pre">${esc(q.notes)}</dd>` : ""}
              ${q.paid_at ? `<dt>Payment</dt><dd><b>${money(q, q.paid_amount ?? q.quote_total)}</b> ${q.payment_method === "paypal" ? "by PayPal" : "marked paid by you"} on ${day(q.paid_at)}${q.paypal_capture_id ? `<small>PayPal transaction ${esc(q.paypal_capture_id)}</small>` : ""}</dd>`
                : q.status === "approved" ? `<dt>Payment</dt><dd>Waiting for the customer to pay${q.paypal_order_id ? " (PayPal checkout started)" : ""}</dd>` : ""}
            </dl>
          </div>
          <div class="card panel">
            <h2>Timeline</h2>
            <ul class="timeline">${(events || []).map((e) => `
              <li><span class="t-date">${new Date(e.created_at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}</span>
                <span><b>${e.status ? esc(STATUS[e.status]?.label || e.status) : "Message"}</b> <small class="muted">by ${esc(e.actor)}</small>
                ${e.message ? `<span class="pre t-msg">${esc(e.message)}</span>` : ""}</span></li>`).join("")}</ul>
          </div>
        </div>

        <form class="card panel admin-form" data-form>
          <h2>Quote and status</h2>
          <div class="grid2">
            <label>Price per ${q.product === "patch" ? "patch" : "pin"} (${esc(q.currency)})<input name="quote_unit" type="number" step="0.01" min="0" value="${unit ?? ""}"></label>
            <label>Total (${esc(q.currency)})<input name="quote_total" type="number" step="0.01" min="0" value="${q.quote_total ?? (unit != null ? (unit * q.quantity).toFixed(2) : "")}"></label>
            <label>Valid until<input name="quote_valid_until" type="date" value="${q.quote_valid_until || plus30()}"></label>
            <label>Status<select name="status">${options}</select></label>
          </div>
          <p class="hint">${q.product === "patch" ? "Patches have no price table: enter the price per patch." : "Price per pin is pre-filled from the price table."} The total updates when you change it.</p>
          <label>Mockup image or PDF
            ${mockUrl ? `<a class="mockup small" href="${esc(mockUrl)}" target="_blank" rel="noopener"><img src="${esc(mockUrl)}" alt="Current mockup"></a>` : ""}
            <input name="mockup" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf">
          </label>
          <label>Manual payment link (optional: customers pay on their quote page by PayPal or card)<input name="payment_url" type="url" placeholder="https://www.paypal.com/…" value="${esc(q.payment_url || "")}"></label>
          <div class="grid2">
            <label>Carrier<input name="carrier" value="${esc(q.carrier || "")}" placeholder="DHL, FedEx…"></label>
            <label>Tracking number<input name="tracking_number" value="${esc(q.tracking_number || "")}"></label>
            <label class="full">Tracking link<input name="tracking_url" type="url" value="${esc(q.tracking_url || "")}"></label>
          </div>
          <label>Message to the customer (emailed, shown in their timeline)<textarea name="message" rows="3" maxlength="4000"></textarea></label>
          <div class="quick">
            ${["requested", "changes_requested", "expired"].includes(q.status) ? `<button class="btn" type="button" data-quick="quoted">Send quote to customer</button>` : ""}
            ${q.status === "approved" ? `<button class="btn" type="button" data-quick="paid">Mark as paid</button>` : ""}
            ${q.status === "paid" ? `<button class="btn" type="button" data-quick="in_production">Start production</button>` : ""}
            ${q.status === "in_production" ? `<button class="btn" type="button" data-quick="shipped">Mark as shipped</button>` : ""}
            ${q.status === "shipped" ? `<button class="btn" type="button" data-quick="delivered">Mark as delivered</button>` : ""}
            <button class="btn btn-ghost" type="submit">Save</button>
          </div>
          <p class="form-msg" role="status"></p>
        </form>
      </div>`;

    const form = $("[data-form]", box), msg = $(".form-msg", form);
    form.quote_unit.addEventListener("input", () => {
      const u = parseFloat(form.quote_unit.value);
      if (!isNaN(u)) form.quote_total.value = (u * q.quantity).toFixed(2);
    });
    const save = async (statusOverride, button) => {
      msg.textContent = ""; msg.classList.remove("ok");
      const st = statusOverride || form.status.value;
      if (st === "quoted" && !form.quote_total.value) { msg.textContent = "Add the price before sending the quote."; return; }
      if (st === "shipped" && !form.tracking_number.value && !form.tracking_url.value) { msg.textContent = "Add tracking details before marking as shipped."; return; }
      button.disabled = true;
      try {
        const patch = {
          quote_unit: form.quote_unit.value, quote_total: form.quote_total.value, quote_valid_until: form.quote_valid_until.value,
          payment_url: form.payment_url.value.trim(), carrier: form.carrier.value.trim(),
          tracking_number: form.tracking_number.value.trim(), tracking_url: form.tracking_url.value.trim(), status: st
        };
        const f = form.mockup.files[0];
        if (f) {
          const path = `${q.id}/${Date.now()}-${f.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").slice(-80)}`;
          const up = await client.storage.from("mockups").upload(path, f, { contentType: f.type || "application/octet-stream" });
          if (up.error) throw up.error;
          patch.mockup_path = path;
        }
        const { error } = await client.rpc("admin_update_quote", { p_id: q.id, p_patch: patch, p_message: form.message.value });
        if (error) throw error;
        showDetail(q.id);
      } catch (err) {
        msg.textContent = err.message || String(err);
      } finally { button.disabled = false; }
    };
    form.addEventListener("submit", (e) => { e.preventDefault(); save(null, $("button[type=submit]", form)); });
    $$("[data-quick]", form).forEach((b) => b.addEventListener("click", () => save(b.dataset.quick, b)));
    window.scrollTo(0, 0);
  }

  // ---------- Session ----------
  $(".back").addEventListener("click", (e) => { e.preventDefault(); location.hash = ""; });
  $(".signout").addEventListener("click", async () => { await client.auth.signOut(); location.hash = ""; });
  window.addEventListener("hashchange", route);
  const setUser = (u) => { user = u; $(".who").hidden = !u; $(".signout").hidden = !u; $(".who").textContent = u ? u.email : ""; };
  if (!client) { setUser(null); route(); return; }
  let started = false;
  client.auth.onAuthStateChange((_e, session) => {
    const was = user?.id;
    setUser(session?.user || null);
    if (!started || was !== user?.id) { started = true; setTimeout(route, 0); }
  });
})();
