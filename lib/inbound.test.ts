import { test } from "node:test";
import assert from "node:assert/strict";
import { ingest } from "./inbound.ts";

// The recipient filter decides whether mail is saved at all, and a rejection is acknowledged (no retry),
// so a regression would silently drop replies, or let replies to notify@ loop back in as new threads.
const email = {
  id: "e1", from: "Ana <ana@gmail.com>", to: ["notify@x.org"], cc: null, received_for: ["notify@x.org"],
  subject: "Re: [TechShare] Hi", html: null, text: "ok", headers: null, message_id: "m1", attachments: [],
};
const reachedDb = { from() { throw new Error("db reached"); } } as never;

test("only mail to the outreach address is ingested", async () => {
  assert.deepEqual(await ingest(null as never, email, "outreach@x.org"), { skipped: "not_for_outreach" });
  await assert.rejects(ingest(reachedDb, { ...email, to: ["TechShare <Outreach@X.org>"] }, "outreach@x.org"), /db reached/);
  await assert.rejects(ingest(reachedDb, { ...email, received_for: ["outreach@x.org"] }, "outreach@x.org"), /db reached/);
  // OUTREACH_FROM set with a display name still matches.
  await assert.rejects(ingest(reachedDb, { ...email, to: ["outreach@x.org"] }, "The TechShare Project <outreach@x.org>"), /db reached/);
});
