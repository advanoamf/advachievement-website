// ===== English site: regional DDP price table and instant estimate =====
// The quote request itself lives in the customer account (/en/account/#new).
(function () {
  const S = window.SITE;
  const R = S.regions;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const tbody = $("[data-region-prices]");
  if (!tbody) return;
  const qty = $("#qty"), out = $("#calc-out");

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
    const q = parseInt(qty.value, 10), r = R[region];
    const row = rowFor(r, q);
    $$("tr", tbody).forEach((tr, i) => tr.classList.toggle("on", r.rows[i] === row));
    out.innerHTML = !q || q < minQty
      ? `Minimum ${minQty} pins`
      : `<strong>${money(r, q * row.price)}</strong> estimated total · ${money(r, row.price)} per pin`;
    // "Request a quote" buttons carry the chosen quantity into the account form
    const link = "/en/account/#new" + (q >= minQty ? `?qty=${q}` : "");
    $$("[data-to-quote]").forEach((a) => (a.href = link));
  };

  $$("[data-region]").forEach((b) => b.addEventListener("click", () => {
    region = b.dataset.region;
    try { localStorage.setItem(KEY, region); } catch (e) {}
    renderTable(); calc();
  }));
  qty.addEventListener("input", calc);
  renderTable(); calc();
})();
