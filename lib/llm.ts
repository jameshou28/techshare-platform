import { GoogleGenAI } from "@google/genai";

// Free Gemini keys, rotated on quota errors. Same approach as jameshou28/grok-discord-bot (src/bot.py):
// try each key at most once per call, move on when one is out of quota, give up when all are.
// Gemini only: no other provider (decided 2026-12-04).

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
  opts: { pauseMs?: number; start?: { i: number } } = {},
) {
  const pos = opts.start ?? { i: keys.length ? Math.floor(Math.random() * keys.length) : 0 };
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
const clients = new Map<string, GoogleGenAI>();
const client = (key: string) => {
  if (!clients.has(key)) {
    // GEMINI_BASE_URL lets local tests point at a fake server; unset in real deployments.
    const baseUrl = process.env.GEMINI_BASE_URL;
    clients.set(key, new GoogleGenAI({ apiKey: key, ...(baseUrl ? { httpOptions: { baseUrl } } : {}) }));
  }
  return clients.get(key)!;
};

export async function generateJson(prompt: string, schema: object, timeoutMs = 15_000): Promise<string> {
  const model = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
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
