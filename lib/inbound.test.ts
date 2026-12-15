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

// A fake db that answers the alias lookup and then stops, so the test sees which path ingest took.
const aliasDb = (row: object | null) => {
  const lookups: unknown[] = [];
  const db = {
    lookups,
    from(t: string) {
      if (t !== "members" && t !== "threads") throw new Error("db reached");
      const q = {
        select: () => q, limit: () => q,
        in: (_c: string, v: unknown) => { lookups.push(v); return q; },
        maybeSingle: async () => ({ data: row, error: null }),
      };
      return q;
    },
  };
  return db;
};

test("mail to a member's address is kept; unknown and reserved ones are not", async () => {
  const known = aliasDb({ id: "m1", active: false, alias: "james" }); // left the team: still kept
  await assert.rejects(ingest(known as never, { ...email, to: ["james@x.org"], received_for: ["james@x.org"] }, "outreach@x.org"), /db reached/);
  assert.deepEqual(known.lookups, [["james"]]);

  const unknown = aliasDb(null);
  assert.deepEqual(await ingest(unknown as never, { ...email, to: ["nobody@x.org"], received_for: [] }, "outreach@x.org"), { skipped: "not_for_outreach" });
  // notify@ never gets as far as a lookup; neither does another domain.
  assert.deepEqual(await ingest(null as never, { ...email, to: ["notify@x.org", "james@other.org"] }, "outreach@x.org"), { skipped: "not_for_outreach" });
});
