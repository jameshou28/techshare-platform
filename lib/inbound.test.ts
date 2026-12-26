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

// A fake db that answers the address lookups and then stops, so the test sees which path ingest took.
const aliasDb = (row: object | null, groups: { alias: string }[] = []) => {
  const lookups: unknown[] = [];
  const db = {
    lookups,
    from(t: string) {
      if (t === "labels") return { select: () => ({ not: async () => ({ data: groups, error: null }) }) };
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

test("mail to a group's address is kept, and goes to the group even when a member is on it too", async () => {
  const db = aliasDb({ id: "m1", active: true, alias: "james" }, [{ alias: "dev" }]);
  await assert.rejects(ingest(db as never, { ...email, to: ["james@x.org", "dev@x.org"], received_for: [] }, "outreach@x.org"), /db reached/);
  assert.deepEqual(db.lookups, [], "no member lookup, so nobody is assigned");
});

// Answers everything ingest asks, with one open thread that has the same subject and contact.
const fullDb = (groups: { alias: string }[], openMailbox: string | null, refMailbox?: string | null, trashed = false) => {
  const inserted: { table: string; row: Record<string, unknown> }[] = [];
  const updated: { table: string; row: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    let one: unknown = null;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "not", "limit", "upsert"]) q[m] = () => q;
    q.update = (row: Record<string, unknown>) => { updated.push({ table, row }); return q; };
    q.insert = (row: Record<string, unknown>) => { inserted.push({ table, row }); one = { id: `new-${table}` }; return q; };
    q.maybeSingle = async () => ({ data: one, error: null });
    q.single = async () => ({ data: one ?? { id: "c1", stage: "partner" }, error: null });
    q.then = (ok: (v: unknown) => unknown) =>
      ok({ data: table === "labels" ? groups : table === "threads" ? [{ id: "open1", subject: "Hi", mailbox: openMailbox, deleted_at: trashed ? "2026-01-01" : null }] : table === "messages" && refMailbox !== undefined ? [{ thread_id: "ref1", message_id_header: "<r@x>", threads: { mailbox: refMailbox } }] : [], error: null });
    return q;
  };
  return { inserted, updated, from };
};

test("group mail joins the group's own thread by subject, never someone else's", async () => {
  const mail = { ...email, to: ["dev@x.org"], received_for: [], subject: "Hi" };
  const other = fullDb([{ alias: "dev" }], null);
  assert.equal((await ingest(other as never, mail, "outreach@x.org") as { threadId: string }).threadId, "new-threads");
  assert.equal(other.inserted[0].row.mailbox, "dev@x.org");
  const own = fullDb([{ alias: "dev" }], "dev@x.org");
  assert.equal((await ingest(own as never, mail, "outreach@x.org") as { threadId: string }).threadId, "open1");
});

const landsIn = async (db: ReturnType<typeof fullDb>, over: object) =>
  (await ingest(db as never, { ...email, received_for: [], subject: "Hi", ...over }, "outreach@x.org") as { threadId: string }).threadId;

test("shared mail doesn't disappear into a group's thread with the same subject", async () => {
  assert.equal(await landsIn(fullDb([{ alias: "dev" }], "dev@x.org"), { to: ["outreach@x.org"] }), "new-threads");
  assert.equal(await landsIn(fullDb([{ alias: "dev" }], "james@x.org"), { to: ["outreach@x.org"] }), "open1", "a member's thread still matches");
});

test("a reply sent only to a group leaves the shared conversation it quotes", async () => {
  const reply = { subject: "Re: other", headers: { "In-Reply-To": "<r@x>" } };
  const db = (ref: string | null) => fullDb([{ alias: "dev" }], null, ref);
  assert.equal(await landsIn(db(null), { ...reply, to: ["dev@x.org"] }), "new-threads");
  assert.equal(await landsIn(db("dev@x.org"), { ...reply, to: ["dev@x.org"] }), "ref1", "the group's own conversation");
  assert.equal(await landsIn(db(null), { ...reply, to: ["outreach@x.org"], cc: ["dev@x.org"] }), "ref1", "group only cc'd: stays put");
});

test("a reply brings its conversation back from Trash; mail that only shares the subject doesn't", async () => {
  const db = fullDb([], null, null, true);
  assert.equal(await landsIn(db, { to: ["outreach@x.org"], headers: { "In-Reply-To": "<r@x>" } }), "ref1");
  assert.equal(db.updated.find((u) => u.table === "threads")?.row.deleted_at, null);
  assert.equal(await landsIn(fullDb([], null, undefined, true), { to: ["outreach@x.org"] }), "new-threads");
});

test("mail from our own domain is dropped, so a notification can't come back in and notify again", async () => {
  for (const from of ["TechShare Outreach <notify@x.org>", "James <James@X.org>"]) {
    assert.deepEqual(await ingest(null as never, { ...email, from, to: ["james@x.org"] }, "outreach@x.org"), { skipped: "from_us" });
  }
  await assert.rejects(ingest(reachedDb, { ...email, from: "ana@sub.x.org.evil.com", to: ["outreach@x.org"] }, "outreach@x.org"), /db reached/);
});

// Admin addresses on the root domain. `admins`: aliases that belong to an active admin. `old`: a root address with threads.
const rootDb = (admins: string[], old: string | null = null, openMailbox: string | null = null, refMailbox?: string | null) => {
  const inserted: { table: string; row: Record<string, unknown> }[] = [];
  const updated: { table: string; row: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    let one: unknown = null;
    let wanted: string[] = [];
    const eqs: Record<string, unknown> = {};
    const q: Record<string, unknown> = {};
    for (const m of ["select", "neq", "not", "limit", "upsert"]) q[m] = () => q;
    q.eq = (c: string, v: unknown) => { eqs[c] = v; return q; };
    q.in = (_c: string, v: string[]) => { wanted = v; return q; };
    q.update = (row: Record<string, unknown>) => { updated.push({ table, row }); return q; };
    q.insert = (row: Record<string, unknown>) => { inserted.push({ table, row }); one = { id: `new-${table}` }; return q; };
    q.maybeSingle = async () => {
      if (table === "members") {
        const alias = eqs.role === "admin" && eqs.active === true ? wanted.find((w) => admins.includes(w)) : undefined;
        return { data: alias ? { id: "a1", active: true, alias } : null, error: null };
      }
      if (table === "threads") return { data: old && wanted.includes(old) ? { mailbox: old } : null, error: null };
      return { data: null, error: null };
    };
    q.single = async () => ({ data: one ?? { id: "c1", stage: "new" }, error: null });
    q.then = (ok: (v: unknown) => unknown) =>
      ok({ data: table === "threads" && openMailbox ? [{ id: "open1", subject: "Hi", mailbox: openMailbox, deleted_at: null }] : table === "messages" && refMailbox !== undefined ? [{ thread_id: "ref1", message_id_header: "<r@x>", threads: { mailbox: refMailbox } }] : [], error: null });
    return q;
  };
  return { inserted, updated, from };
};
const toRoot = (db: unknown, over: object = {}) =>
  ingest(db as never, { ...email, to: ["james@x.org"], received_for: [], subject: "Hi", ...over }, "outreach@mail.x.org");

test("an admin's root-domain address makes an admin-only thread that's theirs, and always notifies", async () => {
  const db = rootDb(["james"]);
  const res = await toRoot(db, { headers: { "Auto-Submitted": "auto-generated" } });
  assert.deepEqual(res, { threadId: "new-threads", messageId: "new-messages", newThread: true, autoReply: false });
  const row = db.inserted.find((i) => i.table === "threads")!.row;
  assert.equal(row.mailbox, "james@x.org");
  assert.equal(row.admin_only, true);
  assert.equal(db.updated.find((u) => u.table === "contacts")!.row.stage, undefined, "a service isn't a lead");
});

test("nobody else has a root-domain address: members, unknown and reserved names are dropped", async () => {
  for (const to of ["sam@x.org", "notify@x.org", "outreach@x.org"]) {
    assert.deepEqual(await toRoot(rootDb(["james"]), { to: [to] }), { skipped: "not_for_outreach" }, to);
  }
});

test("a former admin's root-domain address keeps receiving, still admin-only", async () => {
  const db = rootDb([], "arun@x.org");
  await toRoot(db, { to: ["arun@x.org"] });
  assert.deepEqual([db.inserted[0].row.mailbox, db.inserted[0].row.admin_only], ["arun@x.org", true]);
});

test("admin mail and shared mail with the same subject never share a thread", async () => {
  const thread = async (open: string, to: string[]) => {
    const db = rootDb(["james"], null, open);
    const { threadId } = (await toRoot(db, { to })) as { threadId: string };
    return [threadId, db.inserted.find((i) => i.table === "threads")?.row.admin_only];
  };
  assert.deepEqual(await thread("james@mail.x.org", ["james@x.org"]), ["new-threads", true]);
  assert.deepEqual(await thread("james@x.org", ["outreach@mail.x.org"]), ["new-threads", false]);
  assert.deepEqual(await thread("james@x.org", ["james@x.org"]), ["open1", undefined], "its own thread");
  assert.deepEqual(await thread("arun@mail.x.org", ["outreach@mail.x.org", "james@x.org"]), ["new-threads", true], "on both: admin-only");
});

test("a reply copied to an admin address never lands in the shared conversation it answers", async () => {
  const over = { to: ["outreach@mail.x.org", "james@x.org"], headers: { "In-Reply-To": "<r@x>" } };
  const shared = rootDb(["james"], null, null, null);
  assert.equal(((await toRoot(shared, over)) as { threadId: string }).threadId, "new-threads");
  assert.equal(shared.inserted[0].row.admin_only, true);
  assert.equal(((await toRoot(rootDb(["james"], null, null, "james@x.org"), over)) as { threadId: string }).threadId, "ref1", "its own conversation");
});

test("a follow-up sent only to the shared address leaves the admin conversation it answers", async () => {
  const db = rootDb(["james"], null, "sam@mail.x.org", "james@x.org"); // open1: the shared conversation, same subject
  const mail = { to: ["outreach@mail.x.org"], headers: { "In-Reply-To": "<r@x>" } };
  assert.equal(((await toRoot(db, mail)) as { threadId: string }).threadId, "open1");
});

test("a reply to two admins stays in the conversation it answers, whichever admin is found first", async () => {
  for (const mailbox of ["james@x.org", "arun@x.org"]) {
    const db = rootDb(["james", "arun"], null, null, mailbox);
    const mail = { to: ["james@x.org", "arun@x.org"], headers: { "In-Reply-To": "<r@x>" } };
    assert.equal(((await toRoot(db, mail)) as { threadId: string }).threadId, "ref1", mailbox);
  }
});
