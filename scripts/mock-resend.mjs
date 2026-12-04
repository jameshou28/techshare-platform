// Local fake Resend for testing sends without a real account.
// Run: node scripts/mock-resend.mjs [log-file]   then set RESEND_BASE_URL=http://127.0.0.1:4555 in .env.local
// Every request is appended to the log file as JSON. Sends to *@fail.test are rejected (to test error handling).
import http from "node:http"; import fs from "node:fs";
let n = 0; const log = process.argv[2] ?? "resend-calls.jsonl";
http.createServer((req, res) => {
  let b = ""; req.on("data", c => b += c); req.on("end", () => {
    fs.appendFileSync(log, JSON.stringify({ method: req.method, url: req.url, body: b ? JSON.parse(b) : null }) + "\n");
    res.setHeader("content-type", "application/json");
    if (req.method === "POST" && req.url === "/emails") { const to = JSON.parse(b).to?.[0] ?? "";
      if (to.endsWith("@fail.test")) { res.statusCode = 422; return res.end(JSON.stringify({ name: "validation_error", message: "Mock rejection", statusCode: 422 })); }
      return res.end(JSON.stringify({ id: `mock-${++n}` })); }
    res.statusCode = 404; res.end(JSON.stringify({ name: "not_found", message: "mock", statusCode: 404 }));
  });
}).listen(4555, () => console.log("mock resend on 4555"));
