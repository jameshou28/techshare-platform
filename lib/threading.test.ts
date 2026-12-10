import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseThread, isAutoReply, isOptOut, normalizeSubject, referencedIds } from "./threading.ts";

const known = (byId: Record<string, string> = {}, open: { id: string; subject: string }[] = []) => ({
  threadByMessageId: new Map(Object.entries(byId)),
  openThreadsForContact: open,
});

test("matches by In-Reply-To / References first", () => {
  const refs = referencedIds({ "In-Reply-To": "<b@x>", References: "<a@x> <b@x>" });
  assert.deepEqual(refs, ["<b@x>", "<a@x>"]);
  assert.equal(chooseThread({ refs, subject: "anything" }, known({ "<a@x>": "T1" }, [{ id: "T2", subject: "anything" }])), "T1");
});

test("falls back to an open thread with the same normalized subject", () => {
  assert.equal(normalizeSubject("Re: FWD: re: Partnership"), "partnership");
  assert.equal(chooseThread({ refs: ["<zz@x>"], subject: "RE: Partnership" }, known({}, [{ id: "T2", subject: "Partnership" }])), "T2");
});

test("starts a new thread when nothing matches, and never merges blank subjects", () => {
  assert.equal(chooseThread({ refs: [], subject: "Something new" }, known({}, [{ id: "T2", subject: "Partnership" }])), null);
  assert.equal(chooseThread({ refs: [], subject: "Re:" }, known({}, [{ id: "T2", subject: "" }])), null);
});

test("opt-out and auto-reply detection", () => {
  assert.equal(isOptOut("STOP\n\nOn Tue someone wrote..."), true);
  assert.equal(isOptOut("Unsubscribe."), true);
  assert.equal(isOptOut("Please don't stop emailing us"), false);
  assert.equal(isAutoReply({ "auto-submitted": "auto-replied" }), true);
  assert.equal(isAutoReply({ "Auto-Submitted": "no" }), false);
  assert.equal(isAutoReply(null), false);
});

test("referenced ids are capped, keeping the nearest ancestors", () => {
  const refs = Array.from({ length: 30 }, (_, i) => `<m${i}@x>`).join(" ");
  const ids = referencedIds({ References: refs });
  assert.equal(ids.length, 20);
  assert.equal(ids[0], "<m29@x>");
});
