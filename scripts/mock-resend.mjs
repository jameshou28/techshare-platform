// Local fake Resend for testing without a real account.
// Run: node scripts/mock-resend.mjs [log-file] [fixtures-dir]
//   then set RESEND_BASE_URL=http://127.0.0.1:4555 in .env.local
// - Every request is appended to the log file as JSON.
// - POST /emails: accepted (returns mock-N), except sends to *@fail.test, which are rejected.
// - GET /emails/receiving/<id>: serves <fixtures-dir>/<id>.json, so a signed webhook can exercise the full inbound path.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

let n = 0;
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
      return json(res, 200, { id: `mock-${++n}` });
    }
    const m = req.url.match(/^\/emails\/receiving\/([\w-]+)$/);
    if (req.method === "GET" && m) {
      const f = path.join(fixtures, `${m[1]}.json`);
      if (fs.existsSync(f)) return json(res, 200, { object: "email", attachments: [], cc: null, bcc: null, reply_to: null, received_for: [], ...JSON.parse(fs.readFileSync(f, "utf8")), id: m[1] });
    }
    json(res, 404, { name: "not_found", message: "mock: not found", statusCode: 404 });
  });
}).listen(4555, () => console.log("mock resend on 4555"));
