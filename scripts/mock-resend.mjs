// Local fake Resend for testing without a real account.
// Run: node scripts/mock-resend.mjs [log-file] [fixtures-dir]
//   then set RESEND_BASE_URL=http://127.0.0.1:4555 in .env.local
// - Every request is appended to the log file as JSON.
// - POST /emails: accepted (returns mock-N), except sends to *@fail.test, which are rejected.
//   An Idempotency-Key repeats the first answer for the same body and is refused (409) for a different one, like Resend.
// - POST /emails/batch: every email accepted.
// - GET /emails/receiving/<id>: serves <fixtures-dir>/<id>.json, so a signed webhook can exercise the full inbound path.
// - GET /emails/receiving/<id>/attachments/<att>: the fixture's attachment of that id, with a download_url
//   back to this server (GET /files/<id>/<att>), which serves placeholder bytes of its content_type.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

let n = 0;
const run = Date.now().toString(36);
const idempotent = new Map(); // key -> { body, id }
const log = process.argv[2] ?? "resend-calls.jsonl";
const fixtures = process.argv[3] ?? "mock-fixtures";
const json = (res, status, body) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body)); };

http.createServer((req, res) => {
  let b = "";
  req.on("data", (c) => (b += c));
  req.on("end", () => {
    fs.appendFileSync(log, JSON.stringify({ method: req.method, url: req.url, body: b ? JSON.parse(b) : null }) + "\n");
    if (req.method === "POST" && req.url === "/emails") {
      const to = JSON.parse(b).to?.[0] ?? "";
      if (to.endsWith("@fail.test")) return json(res, 422, { name: "validation_error", message: "Mock rejection", statusCode: 422 });
      const key = req.headers["idempotency-key"];
      const seen = key && idempotent.get(key);
      if (seen && seen.body !== b) return json(res, 409, { name: "invalid_idempotent_request", message: "Same idempotency key, different body", statusCode: 409 });
      if (seen) return json(res, 200, { id: seen.id });
      const id = `mock-${run}-${++n}`; // unique across restarts, like Resend's ids
      if (key) idempotent.set(key, { body: b, id });
      return json(res, 200, { id });
    }
    if (req.method === "POST" && req.url === "/emails/batch") {
      return json(res, 200, { data: JSON.parse(b).map(() => ({ id: `mock-${run}-${++n}` })) });
    }
    const fixture = (id) => { const f = path.join(fixtures, `${id}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null; };
    const a = req.url.match(/^\/(?:emails\/receiving\/([\w-]+)\/attachments|files\/([\w-]+))\/([\w-]+)$/);
    const att = req.method === "GET" && a && fixture(a[1] ?? a[2])?.attachments?.find((x) => x.id === a[3]);
    if (att && req.url.startsWith("/files/")) { res.setHeader("content-type", att.content_type); return res.end(`mock attachment: ${att.filename}`); }
    if (att) return json(res, 200, { object: "attachment", ...att, download_url: `http://127.0.0.1:4555/files/${a[1]}/${a[3]}`, expires_at: new Date(Date.now() + 3600e3).toISOString() });
    const m = req.url.match(/^\/emails\/receiving\/([\w-]+)$/);
    if (req.method === "GET" && m) {
      const fx = fixture(m[1]);
      if (fx) return json(res, 200, { object: "email", attachments: [], cc: null, bcc: null, reply_to: null, received_for: [], ...fx, id: m[1] });
    }
    json(res, 404, { name: "not_found", message: "mock: not found", statusCode: 404 });
  });
}).listen(4555, () => console.log("mock resend on 4555"));
