// Local stand-in for the Netlify notify function (development only).
// Usage: OUT_DIR=/some/dir node scripts/notify-dev.mjs
// The local database posts timeline events here; every email is saved as an .html file instead of being sent.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import handler, { buildEmails } from "../netlify/functions/notify.mjs";

const PORT = 8899;
const OUT = process.env.OUT_DIR || "notify-out";
process.env.NOTIFY_SECRET ||= "local-dev-secret-not-for-production-0001";
process.env.ADMIN_EMAIL ||= "admin@example.test";
process.env.SITE_URL ||= "http://localhost:8765";
fs.mkdirSync(OUT, { recursive: true });
let n = 0;

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks).toString();
  const request = new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, body: req.method === "POST" ? body : undefined });
  const response = await handler(request);
  if (response.status === 200) {
    for (const m of buildEmails(JSON.parse(body), process.env)) {
      const file = path.join(OUT, `${String(++n).padStart(3, "0")}-${m.to.replace(/[^a-z0-9]/gi, "_")}.html`);
      fs.writeFileSync(file, `<!-- to: ${m.to} | subject: ${m.subject} -->\n${m.html}`);
      console.log(`email ${n}: to=${m.to} | ${m.subject}`);
    }
  } else console.log(`rejected ${response.status}`);
  res.writeHead(response.status, { "Content-Type": "application/json" });
  res.end(await response.text());
}).listen(PORT, () => console.log(`notify-dev listening on ${PORT}`));
