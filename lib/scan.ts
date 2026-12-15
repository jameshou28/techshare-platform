import { generateJson } from "./llm.ts";
import { GEMINI_SCHEMA, parseGemini, regexScan, scanPrompt, UNAVAILABLE, type ScanResult } from "./scan-rules.ts";

// Runs before every outbound send. The pattern check runs first, so credentials, ID and card numbers
// are blocked without the text ever going to Gemini (on the free keys, Google may use prompts for training).
export async function scanOutgoing(p: { subject: string; body: string; to: string }): Promise<ScanResult> {
  const hits = regexScan(`${p.subject}\n${p.body}`);
  if (hits.length) return { verdict: "block", findings: hits, source: "regex" };

  try {
    const raw = await generateJson(
      scanPrompt({ subject: p.subject, body: p.body, recipientDomain: p.to.split("@")[1] ?? "" }),
      GEMINI_SCHEMA,
    );
    const parsed = parseGemini(raw);
    if (!parsed) return UNAVAILABLE;
    // ponytail: "gemini" means the AI layer, whether AI Gateway or the free Gemini keys answered. Kept so stored
    // scans stay one shape; split it if anyone needs to tell them apart.
    return { ...parsed, source: "gemini" };
  } catch (e) {
    console.error("scan unavailable:", e); // no keys, all out of quota, timeout, or API error
    return UNAVAILABLE;
  }
}
