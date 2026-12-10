import { test } from "node:test";
import assert from "node:assert/strict";
import { bareAddress, chooseThread, htmlToText, isAutoReply, isMessageId, isOptOut, normalizeSubject, referencedIds, stripMeta } from "./threading.ts";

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

test("the sender is the last <address>, not one hidden in the display name", () => {
  assert.equal(bareAddress('"<Partner@Org.org>" <attacker@evil.com>'), "attacker@evil.com");
  assert.equal(bareAddress("Maria <Maria@Lib.org>"), "maria@lib.org");
  assert.equal(bareAddress(" plain@x.org "), "plain@x.org");
});

test("message ids with quotes, commas or brackets are refused", () => {
  assert.equal(isMessageId("<a.b-c@x.org>"), true);
  for (const bad of ['<a"b@x>', "<a,b@x>", "<a(b)@x>", "<a\\b@x>", "no-brackets@x", "<a b@x>", null]) assert.equal(isMessageId(bad), false, String(bad));
  assert.deepEqual(referencedIds({ References: '<ok@x> <a"b@x> <fine@y>' }), ["<fine@y>", "<ok@x>"]);
});

test("an HTML-only STOP reply still opts out", () => {
  const gmail = '<div dir="ltr">STOP</div><br><div class="gmail_quote">On Tue, Ana wrote:<br><blockquote>hi</blockquote></div>';
  assert.equal(isOptOut(htmlToText(gmail)), true);
  assert.equal(isOptOut(htmlToText("<p>Please stop by our office</p>")), false);
});

test("meta tags are stripped even when nested to reassemble", () => {
  assert.equal(stripMeta('<me<meta>ta http-equiv="refresh" content="0;url=x"><p>hi</p>'), "<p>hi</p>");
  assert.equal(stripMeta('<META HTTP-EQUIV=REFRESH CONTENT="1"><p>x</p><meta charset="utf-8">'), "<p>x</p>");
});
