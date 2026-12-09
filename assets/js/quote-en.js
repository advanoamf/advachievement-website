// ===== English site: regional DDP price table, instant estimate and quote request form =====
(function () {
  const S = window.SITE;
  const R = S.regions;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const MAX_FILE_MB = 8;

  const tbody = $("[data-region-prices]");
  if (!tbody) return;
  const qty = $("#qty"), out = $("#calc-out");
  const form = $("#quote-form");
  const fQty = $("#f-qty"), fCountry = $("#f-country"), fRegion = $("#f-region"), fEstimate = $("#f-estimate");
  const summary = $("#quote-summary");

  const money = (r, n) => r.currency + n.toLocaleString(r.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rowFor = (r, q) => r.rows.find((x) => q >= x.from && (x.to === null || q <= x.to));
  const minQty = R.us.rows[0].from;

  // Region: remembered choice, else a guess from the visitor's time zone
  const KEY = "en-region";
  let region;
  try { region = localStorage.getItem(KEY); } catch (e) {}
  if (!R[region]) {
    let tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    region = tz.startsWith("Europe/") ? "eu" : "us";
  }

  // Estimate text for a region and quantity ("other" region = no table price)
  const estimate = (reg, q) => {
    if (!q || q < minQty) return { ok: false, html: `Minimum ${minQty} pins` };
    const r = R[reg];
    if (!r) return { ok: false, html: "Shipping to this country is quoted separately. Send your request and we'll price it." };
    const row = rowFor(r, q);
    return { ok: true, text: `${money(r, q * row.price)} (${money(r, row.price)} per pin, ${r.code})`,
      html: `<strong>${money(r, q * row.price)}</strong> estimated total · ${money(r, row.price)} per pin` };
  };

  const renderTable = () => {
    const r = R[region];
    tbody.innerHTML = r.rows.map((x) =>
      `<tr><td>${x.to ? `${x.from}–${x.to}` : `${x.from}+`}</td><td>${money(r, x.price)}</td></tr>`).join("");
    $$("[data-region]").forEach((b) => {
      const on = b.dataset.region === region;
      b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on));
    });
  };

  const calc = () => {
    const q = parseInt(qty.value, 10);
    const row = rowFor(R[region], q);
    $$("tr", tbody).forEach((tr, i) => tr.classList.toggle("on", R[region].rows[i] === row));
    out.innerHTML = estimate(region, q).html;
  };

  $$("[data-region]").forEach((b) => b.addEventListener("click", () => {
    region = b.dataset.region;
    try { localStorage.setItem(KEY, region); } catch (e) {}
    renderTable(); calc(); syncSummary();
  }));
  qty.addEventListener("input", calc);

  // "Request your official quote" carries the calculator quantity into the form
  $$("[data-to-quote]").forEach((a) => a.addEventListener("click", () => {
    const q = parseInt(qty.value, 10);
    if (fQty && q >= minQty) { fQty.value = q; syncSummary(); }
  }));

  // ----- Quote form -----
  const formRegion = () => {
    const opt = fCountry && fCountry.selectedOptions[0];
    return opt && opt.value ? (opt.closest("optgroup") || {}).dataset?.region || "other" : region;
  };

  function syncSummary() {
    if (!form) return;
    const reg = formRegion(), q = parseInt(fQty.value, 10);
    const e = estimate(reg, q);
    fRegion.value = R[reg] ? R[reg].label : "Other";
    fEstimate.value = e.ok ? e.text : "";
    summary.innerHTML = e.html;
  }

  if (form) {
    fQty.addEventListener("input", syncSummary);
    fCountry.addEventListener("change", syncSummary);

    // Artwork: upload a file, or ask us to design it
    const file = $("#f-artwork"), desc = $("#f-describe");
    const syncDesign = () => {
      const mode = (form.querySelector('input[name="design"]:checked') || {}).value;
      const upload = mode === "I'll upload my artwork";
      $("#upload-box").hidden = !upload;
      file.required = upload;
      desc.required = !upload;
      $("#describe-label").textContent = upload ? "Anything we should know about the artwork? (optional)" : "Describe your pin: symbol, name, colors, text";
    };
    $$('input[name="design"]', form).forEach((r) => r.addEventListener("change", syncDesign));
    file.addEventListener("change", () => {
      const f = file.files[0];
      file.setCustomValidity(f && f.size > MAX_FILE_MB * 1024 * 1024 ? `Please choose a file under ${MAX_FILE_MB} MB, or email it after sending this form.` : "");
    });

    // The date can't be in the past
    const due = $("#f-due");
    if (due) due.min = new Date().toISOString().slice(0, 10);

    // Where the visitor came from (Instagram / Facebook links)
    try { $("#f-source").value = sessionStorage.getItem("visit-src") || ""; } catch (e) {}

    form.addEventListener("submit", (e) => {
      syncSummary();
      if (!form.checkValidity()) { e.preventDefault(); form.reportValidity(); return; }
      const btn = $("button[type=submit]", form);
      btn.disabled = true; btn.textContent = "Sending…";
    });
    syncDesign();
  }

  renderTable(); calc(); syncSummary();
})();
