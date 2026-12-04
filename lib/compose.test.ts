import { test } from "node:test";
import assert from "node:assert/strict";
import { isEmail, replySubject, textToHtml, threadingHeaders, withFooter } from "./compose.ts";

test("reply subject gets one Re:", () => {
  assert.equal(replySubject("Partnership"), "Re: Partnership");
  assert.equal(replySubject("RE: Partnership"), "RE: Partnership");
});

test("footer carries mailing address and opt-out line", () => {
  const out = withFooter("Hi there\n\n", "1 Main St");
  assert.match(out, /^Hi there\n\n--\n1 Main St\nReply STOP/);
});

test("compose text becomes escaped HTML", () => {
  assert.equal(textToHtml("Hi <b>you</b>\nline 2\n\nNext"), "<p>Hi &lt;b&gt;you&lt;/b&gt;<br>line 2</p>\n<p>Next</p>");
});

test("textarea CRLF still splits paragraphs", () => {
  assert.equal(textToHtml("a\r\n\r\nb\r\nc"), "<p>a</p>\n<p>b<br>c</p>");
});

test("threading headers", () => {
  assert.deepEqual(threadingHeaders([], "<me@x>"), { "Message-ID": "<me@x>" });
  assert.deepEqual(threadingHeaders(["<a@x>", "", "<b@x>"], "<me@x>"), {
    "Message-ID": "<me@x>", "In-Reply-To": "<b@x>", References: "<a@x> <b@x>",
  });
});

test("email check", () => {
  assert.equal(isEmail("maria@riverside-library.org"), true);
  assert.equal(isEmail("Maria <m@x.org>"), false);
  assert.equal(isEmail("nope"), false);
});
