// ===== Shared code for /en/account/ and /en/admin/: Supabase client, sign-in, status labels =====
(function () {
  // Supabase project per environment. The publishable (anon) key is meant to be public; the data is protected by row-level security.
  const ENV = {
    local: { url: "http://127.0.0.1:54321", key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0" },
    prod: { url: "https://obtrxwpjyoycctkgpkei.supabase.co", key: "sb_publishable_IquucTwO0G8TnCzIo06HNQ_ekpSmkkZ" }
  };
  const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
  const cfg = isLocal ? ENV.local : ENV.prod;
  const ready = !cfg.url.startsWith("PROD_");
  const client = ready ? window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, detectSessionInUrl: true } }) : null;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const STATUS = {
    requested: { label: "Request received", tone: "info", text: "We're preparing your official quote and design mockup. Expect it within about 1 business day." },
    quoted: { label: "Quote ready", tone: "action", text: "Your official quote and mockup are ready. Approve them, or ask for changes." },
    changes_requested: { label: "Changes requested", tone: "info", text: "We're working on the changes you asked for, and will send an updated quote." },
    approved: { label: "Approved, awaiting payment", tone: "action", text: "Thanks for approving! Production starts once payment is received." },
    paid: { label: "Paid", tone: "ok", text: "Payment received. Your pins are going into production." },
    in_production: { label: "In production", tone: "ok", text: "Your pins are being made. Production and delivery take about a month from payment." },
    shipped: { label: "Shipped", tone: "ok", text: "Your pins are on their way, with all import duties paid." },
    delivered: { label: "Delivered", tone: "done", text: "Your pins have arrived. Enjoy them!" },
    cancelled: { label: "Cancelled", tone: "muted", text: "This request was cancelled." },
    expired: { label: "Expired", tone: "muted", text: "This quote expired. Ask for an updated quote to continue." }
  };
  const chip = (s) => `<span class="status s-${STATUS[s]?.tone || "info"}">${esc(STATUS[s]?.label || s)}</span>`;
  const money = (q, n) => (n == null || n === "" ? "–" : (q.currency === "EUR" ? "€" : "$") + Number(n).toLocaleString(q.currency === "EUR" ? "en-IE" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const day = (d) => (d ? new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

  // Sign-in box: email → link + one-time code (6–10 digits, per project setting)
  function renderSignIn(el, { title, intro, redirect }) {
    el.innerHTML = `
      <div class="auth card">
        <h1>${esc(title)}</h1>
        <p class="sub">${intro}</p>
        <form class="auth-email">
          <label>Email <input type="email" name="email" autocomplete="email" required></label>
          <button class="btn btn-block" type="submit">Email me a sign-in link</button>
        </form>
        <form class="auth-code" hidden>
          <p class="sent">We've sent a sign-in link to <b class="to"></b>. Open it on this device, or enter the code from the email.</p>
          <p class="spam-hint">Can't find it? It takes up to a minute. Check your <b>Spam</b> or <b>Promotions</b> folder, and mark it "Not spam" so our quote emails reach your inbox.</p>
          <label>Code from the email <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" required></label>
          <button class="btn btn-block" type="submit">Sign in</button>
          <button class="linkish again" type="button">Use a different email</button>
        </form>
        <p class="form-msg" role="status"></p>
      </div>`;
    const fEmail = el.querySelector(".auth-email"), fCode = el.querySelector(".auth-code"), msg = el.querySelector(".form-msg");
    if (!client) { msg.textContent = "Accounts are being set up. Please message us on WhatsApp for now."; fEmail.querySelector("button").disabled = true; return; }
    let email = "";
    fEmail.addEventListener("submit", async (e) => {
      e.preventDefault();
      email = fEmail.email.value.trim().toLowerCase();
      const b = fEmail.querySelector("button"); b.disabled = true; msg.textContent = "Sending…";
      const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + redirect, shouldCreateUser: true } });
      b.disabled = false;
      if (error) { msg.textContent = error.message; return; }
      msg.textContent = ""; fEmail.hidden = true; fCode.hidden = false; fCode.querySelector(".to").textContent = email; fCode.code.focus();
    });
    fCode.addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = fCode.querySelector("button[type=submit]"); b.disabled = true; msg.textContent = "Checking…";
      const { error } = await client.auth.verifyOtp({ email, token: fCode.code.value.trim(), type: "email" });
      b.disabled = false;
      msg.textContent = error ? "That code didn't work. Check it, or request a new link." : "";
    });
    el.querySelector(".again").addEventListener("click", () => { fCode.hidden = true; fEmail.hidden = false; msg.textContent = ""; });
  }

  window.SB = { client, ready, esc, STATUS, chip, money, day, renderSignIn };
})();
