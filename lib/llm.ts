import { GoogleGenAI } from "@google/genai";

// Vercel AI Gateway when AI_GATEWAY_API_KEY is set: AI_GATEWAY_MODEL, default amazon/ergo-1.0 (covered by
// Vercel's Token Pass; served from Amazon Bedrock, which doesn't train on prompts). Otherwise, and whenever the
// gateway fails, free Gemini keys rotated on quota errors.
// Rotation follows jameshou28/grok-discord-bot (src/bot.py): try each key at most once per call, move on when
// one is out of quota, give up when all are.

export class AllKeysExhausted extends Error {}

export function isQuotaError(e: unknown): boolean {
  const status = (e as { status?: number })?.status;
  const msg = String((e as Error)?.message ?? e).toLowerCase();
  return status === 429 || /quota|resource_exhausted|rate limit|\b429\b/.test(msg);
}

export function parseKeys(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((k) => k.trim()).filter(Boolean);
}

// Generic so tests can pass a fake `call`. `start` is the shared rotation index.
export function makeRotator<T>(
  keys: string[],
  call: (key: string) => Promise<T>,
  opts: { pauseMs?: number; start: { i: number } },
) {
  const pos = opts.start;
  return async (): Promise<T> => {
    if (!keys.length) throw new AllKeysExhausted("no GEMINI_API_KEYS configured");
    for (let tried = 0; tried < keys.length; tried++) {
      try {
        return await call(keys[pos.i]);
      } catch (e) {
        if (!isQuotaError(e)) throw e;
        pos.i = (pos.i + 1) % keys.length;
        if (opts.pauseMs) await new Promise((r) => setTimeout(r, opts.pauseMs));
      }
    }
    throw new AllKeysExhausted(`all ${keys.length} Gemini keys are out of quota`);
  };
}

// One shared index per server instance. Instances are short-lived on Vercel, so each
// starts at a random key to spread load across keys.
const KEYS = parseKeys(process.env.GEMINI_API_KEYS);
const position = { i: KEYS.length ? Math.floor(Math.random() * KEYS.length) : 0 };
// GEMINI_BASE_URL lets local tests point at a fake server; unset in real deployments.
const client = (key: string) =>
  new GoogleGenAI({ apiKey: key, ...(process.env.GEMINI_BASE_URL ? { httpOptions: { baseUrl: process.env.GEMINI_BASE_URL } } : {}) });

// OpenAI-style chat completions with a JSON schema. AI_GATEWAY_BASE_URL is for tests only.
export const GATEWAY_MODEL = "amazon/ergo-1.0";
export async function viaGateway(key: string, model: string, prompt: string, schema: object, timeoutMs: number): Promise<string> {
  const res = await fetch(`${process.env.AI_GATEWAY_BASE_URL || "https://ai-gateway.vercel.sh/v1"}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_schema", json_schema: { name: "result", schema } },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`AI Gateway ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  return data.choices?.[0]?.message?.content ?? "";
}

export async function generateJson(prompt: string, schema: object, timeoutMs = 15_000): Promise<string> {
  const model = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
  const gatewayKey = process.env.AI_GATEWAY_API_KEY;
  if (gatewayKey) {
    try {
      return await viaGateway(gatewayKey, process.env.AI_GATEWAY_MODEL || GATEWAY_MODEL, prompt, schema, timeoutMs);
    } catch (e) {
      if (!KEYS.length) throw e;
      console.error("AI Gateway failed, using free Gemini keys:", e); // out of credits, outage, timeout
    }
  }
  const run = makeRotator(
    KEYS,
    async (key) => {
      const res = await client(key).models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          // No temperature: Google says Gemini 3 should keep its default (1.0); lower values can loop.
          abortSignal: AbortSignal.timeout(timeoutMs),
        },
      });
      return res.text ?? "";
    },
    { pauseMs: 1000, start: position },
  );
  return run();
}
