import { test } from "node:test";
import assert from "node:assert/strict";
import { AllKeysExhausted, isQuotaError, makeRotator, parseKeys } from "./llm.ts";

const quota = Object.assign(new Error("RESOURCE_EXHAUSTED: quota exceeded"), { status: 429 });

test("parses comma-separated keys", () => {
  assert.deepEqual(parseKeys(" k1, k2 ,,k3 "), ["k1", "k2", "k3"]);
  assert.deepEqual(parseKeys(undefined), []);
});

test("quota errors are recognized by status or message", () => {
  assert.equal(isQuotaError({ status: 429 }), true);
  assert.equal(isQuotaError(new Error("You exceeded your current quota")), true);
  assert.equal(isQuotaError(new Error("400 invalid argument")), false);
});

test("rotates to the next key on quota error and remembers it", async () => {
  const seen: string[] = [];
  const start = { i: 0 };
  const run = makeRotator(["k1", "k2", "k3"], async (k) => {
    seen.push(k);
    if (k === "k1") throw quota;
    return `ok via ${k}`;
  }, { start });
  assert.equal(await run(), "ok via k2");
  assert.deepEqual(seen, ["k1", "k2"]);
  assert.equal(start.i, 1, "next call starts at the working key");
});

test("tries each key once, then gives up", async () => {
  let calls = 0;
  const run = makeRotator(["k1", "k2"], async () => { calls++; throw quota; }, { start: { i: 0 } });
  await assert.rejects(run(), AllKeysExhausted);
  assert.equal(calls, 2);
});

test("non-quota errors are not retried on other keys", async () => {
  let calls = 0;
  const run = makeRotator(["k1", "k2"], async () => { calls++; throw new Error("400 bad request"); }, { start: { i: 0 } });
  await assert.rejects(run(), /400 bad request/);
  assert.equal(calls, 1);
});

test("no keys configured", async () => {
  await assert.rejects(makeRotator([], async () => "x", { start: { i: 0 } })(), AllKeysExhausted);
});
