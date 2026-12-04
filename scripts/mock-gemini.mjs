// Local fake Gemini for testing the outgoing-mail scan without real keys.
// Run: node scripts/mock-gemini.mjs [log-file]
//   then in .env.local: GEMINI_BASE_URL=http://127.0.0.1:4556 and GEMINI_API_KEYS=quota-1,good-1
// - Keys starting with "quota" answer 429 RESOURCE_EXHAUSTED (tests key rotation).
// - The verdict comes from words in the email: WARNME -> warn, BLOCKME -> block, BADJSON -> invalid JSON, SLOWME -> 20s delay. Otherwise ok.
// - Every request (key + prompt) is appended to the log file.
import http from "node:http";
import fs from "node:fs";

const log = process.argv[2] ?? "gemini-calls.jsonl";
const json = (res, status, body) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body)); };
const answer = (res, text) => json(res, 200, { candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }] });

http.createServer((req, res) => {
  let b = "";
  req.on("data", (c) => (b += c));
  req.on("end", async () => {
    const key = req.headers["x-goog-api-key"] ?? new URL(req.url, "http://x").searchParams.get("key") ?? "";
    const body = b ? JSON.parse(b) : {};
    const prompt = JSON.stringify(body.contents ?? "");
    fs.appendFileSync(log, JSON.stringify({ url: req.url, key, prompt }) + "\n");
    if (!/:generateContent/.test(req.url)) return json(res, 404, { error: { code: 404, message: "mock: not found" } });
    if (String(key).startsWith("quota")) return json(res, 429, { error: { code: 429, message: "Resource has been exhausted (e.g. check quota).", status: "RESOURCE_EXHAUSTED" } });
    if (prompt.includes("SLOWME")) await new Promise((r) => setTimeout(r, 20_000));
    if (prompt.includes("BADJSON")) return answer(res, "sure, looks fine!");
    if (prompt.includes("BLOCKME")) return answer(res, JSON.stringify({ verdict: "block", findings: [{ category: "Threat", excerpt: "BLOCKME", reason: "Threatening language." }] }));
    if (prompt.includes("WARNME")) return answer(res, JSON.stringify({ verdict: "warn", findings: [{ category: "Personal data", excerpt: "WARNME", reason: "Mentions a student's home address." }] }));
    answer(res, JSON.stringify({ verdict: "ok", findings: [] }));
  });
}).listen(4556, () => console.log("mock gemini on 4556"));
